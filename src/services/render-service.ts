import { Resvg } from '@resvg/resvg-js';
import { pluginState } from '../core/state';

export interface RenderPayload {
    uid: string;
    authorName: string;
    avatarUrl?: string;
    badge: string; // "动态", "直播", "视频", "专栏" 等
    title?: string;
    text: string;
    timestamp: number;
    images: string[];
    url: string;
    ipLocation?: string; // UP主实际IP属地
}

interface FetchedImage {
    base64: string;
    aspectRatio: number;
}

function getImageAspectRatio(buffer: Buffer): number {
    try {
        // PNG
        if (buffer.readUInt32BE(0) === 0x89504E47) {
            const width = buffer.readUInt32BE(16);
            const height = buffer.readUInt32BE(20);
            if (width > 0 && height > 0) return width / height;
        }
        // JPEG
        if (buffer.readUInt16BE(0) === 0xFFD8) {
            let offset = 2;
            while (offset < buffer.length) {
                if (offset + 4 > buffer.length) break;
                const marker = buffer.readUInt16BE(offset);
                offset += 2;
                if (marker >= 0xFFC0 && marker <= 0xFFC3) {
                    if (offset + 5 > buffer.length) break;
                    offset += 3; // skip length and precision
                    const height = buffer.readUInt16BE(offset);
                    const width = buffer.readUInt16BE(offset + 2);
                    if (width > 0 && height > 0) return width / height;
                    break;
                } else {
                    const segmentLength = buffer.readUInt16BE(offset);
                    offset += segmentLength;
                }
            }
        }
        // WebP
        if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
            const type = buffer.toString('ascii', 12, 16);
            if (type === 'VP8 ') {
                const width = buffer.readUInt16LE(26) & 0x3FFF;
                const height = buffer.readUInt16LE(28) & 0x3FFF;
                if (width > 0 && height > 0) return width / height;
            } else if (type === 'VP8L') {
                const val = buffer.readUInt32LE(21);
                const width = (val & 0x3FFF) + 1;
                const height = ((val >> 14) & 0x3FFF) + 1;
                if (width > 0 && height > 0) return width / height;
            } else if (type === 'VP8X') {
                const width = (buffer.readUIntLE(24, 3)) + 1;
                const height = (buffer.readUIntLE(27, 3)) + 1;
                if (width > 0 && height > 0) return width / height;
            }
        }
    } catch (e) {
        // ignore
    }
    return 1.6; // fallback default aspect ratio (approx 16:10)
}

// 辅助函数：下载图片并转换为 Base64 及比例
async function fetchImageAsBase64(url: string): Promise<FetchedImage | null> {
    if (!url) return null;
    try {
        const res = await fetch(url, {
            headers: {
                'User-Agent': pluginState.config.userAgent,
                'Referer': 'https://www.bilibili.com',
            },
        });
        if (!res.ok) return null;
        const arrayBuffer = await res.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const mime = res.headers.get('content-type') || 'image/png';
        const base64 = `data:${mime};base64,${buffer.toString('base64')}`;
        const aspectRatio = getImageAspectRatio(buffer);
        return { base64, aspectRatio };
    } catch (e) {
        pluginState.log('warn', `Failed to fetch image for rendering: ${url}`, e);
        return null;
    }
}

// 辅助函数：XML 字符转义
function escapeXml(unsafe: string): string {
    return unsafe.replace(/[<>&'"]/g, (c) => {
        switch (c) {
            case '<': return '&lt;';
            case '>': return '&gt;';
            case '&': return '&amp;';
            case '\'': return '&apos;';
            case '"': return '&quot;';
            default: return c;
        }
    });
}

// 辅助函数：文本自动换行
function wrapText(text: string, fontSize: number, maxWidth: number): string[] {
    const lines: string[] = [];
    const paragraphs = text.split('\n');

    for (const para of paragraphs) {
        let currentLine = '';
        let currentWidth = 0;

        for (let i = 0; i < para.length; i++) {
            const char = para[i];
            // 估算字符宽度：中文字符约等于 fontSize，英文字符约等于 0.6 * fontSize
            const charWidth = char.charCodeAt(0) > 127 ? fontSize : fontSize * 0.6;

            if (currentWidth + charWidth > maxWidth) {
                lines.push(currentLine);
                currentLine = char;
                currentWidth = charWidth;
            } else {
                currentLine += char;
                currentWidth += charWidth;
            }
        }
        lines.push(currentLine);
    }

    return lines;
}

// 核心渲染函数：生成 SVG 并使用 resvg 转换为 PNG Buffer
export async function renderToPng(payload: RenderPayload): Promise<Buffer> {
    const config = pluginState.config;
    const width = config.imageCardWidth || 800;
    const fontSize = config.imageCardFontSize || 20;
    const padding = 30;
    const contentWidth = width - padding * 2;

    const infoFontSize = config.imageCardInfoFontSize || 14;
    const nicknameFontSize = infoFontSize + 8; // default 22
    const metaFontSize = infoFontSize - 1; // default 13
    const footerFontSize = infoFontSize - 2; // default 12

    // 1. 准备头像 Base64
    let avatarBase64: string | null = null;
    if (config.imageCardShowAvatar && payload.avatarUrl) {
        const avatarRes = await fetchImageAsBase64(payload.avatarUrl);
        if (avatarRes) {
            avatarBase64 = avatarRes.base64;
        }
    }

    // 仅使用 B 站 API 返回的 UP 主实际 IP 属地
    const ipLocation = payload.ipLocation ? payload.ipLocation.trim() : '';

    // 2. 准备动态图片 Base64
    const imagesToRender: FetchedImage[] = [];
    if (config.dynamicMessageIncludeImage && payload.images && payload.images.length > 0) {
        const maxImages = config.imageCardMaxImages ?? 9;
        const targetImages = payload.images.slice(0, maxImages);
        for (const imgUrl of targetImages) {
            const imgRes = await fetchImageAsBase64(imgUrl);
            if (imgRes) {
                imagesToRender.push(imgRes);
            }
        }
    }

    // 3. 文本换行计算
    const wrappedLines = payload.text ? wrapText(payload.text, fontSize, contentWidth) : [];

    // 4. 动态计算 SVG 高度
    let currentY = padding;

    // 头部高度 (头像 + 昵称 + UID/时间/IP + 类型徽章)
    // 头像放大 50%：原大小 60，放大后 90
    const avatarSize = config.imageCardShowAvatar ? 90 : 0;
    const headerHeight = config.imageCardShowAvatar ? 100 : 40;
    const avatarX = padding;
    const avatarY = padding;
    
    const textStartX = config.imageCardShowAvatar ? padding + avatarSize + 15 : padding;
    
    currentY += headerHeight;

    // 标题高度
    let titleY = 0;
    const hasTitle = config.dynamicMessageIncludeTitle && payload.title;
    if (hasTitle) {
        currentY += 15; // 间距
        titleY = currentY + fontSize * 1.2; // text baseline
        currentY += fontSize * 1.5;
    }

    // 正文高度
    const textLinesY: number[] = [];
    const hasContent = config.dynamicMessageIncludeContent && wrappedLines.length > 0;
    if (hasContent) {
        currentY += 15; // 间距
        for (let i = 0; i < wrappedLines.length; i++) {
            textLinesY.push(currentY + fontSize * 1.1);
            currentY += fontSize * 1.5;
        }
    }

    // 图片网格高度
    let imagesSvg = '';
    if (imagesToRender.length > 0) {
        currentY += 20; // 间距
        const imgGap = 10;
        const count = imagesToRender.length;

        if (count === 1) {
            // 单图：完整展示，控制大小与范围，水平居中
            const firstImg = imagesToRender[0];
            const ratio = firstImg.aspectRatio;
            const maxWidth = Math.min(contentWidth, 600);
            const maxHeight = 360;

            let imgWidth = maxWidth;
            let imgHeight = maxWidth / ratio;
            if (imgHeight > maxHeight) {
                imgHeight = maxHeight;
                imgWidth = maxHeight * ratio;
            }

            const imgX = padding + (contentWidth - imgWidth) / 2;

            imagesSvg = `<image href="${firstImg.base64}" x="${imgX}" y="${currentY}" width="${imgWidth}" height="${imgHeight}" preserveAspectRatio="xMidYMid meet" clip-path="url(#img-clip)"/>`;
            currentY += imgHeight;
        } else {
            // 多图：网格布局，紧贴顶部，水平居中裁剪
            const cols = count === 2 || count === 4 ? 2 : 3;
            const colWidth = (contentWidth - (cols - 1) * imgGap) / cols;
            const rowHeight = colWidth * 0.75; // 4:3 比例

            for (let i = 0; i < count; i++) {
                const col = i % cols;
                const row = Math.floor(i / cols);
                const imgX = padding + col * (colWidth + imgGap);
                const imgY = currentY + row * (rowHeight + imgGap);
                imagesSvg += `<image href="${imagesToRender[i].base64}" x="${imgX}" y="${imgY}" width="${colWidth}" height="${rowHeight}" preserveAspectRatio="xMidYMin slice" clip-path="url(#img-clip)"/>`;
            }

            const rows = Math.ceil(count / cols);
            currentY += rows * rowHeight + (rows - 1) * imgGap;
        }
    }

    // 底部高度 (时间 + 链接)
    currentY += 25; // 间距
    const footerY = currentY + 14;
    currentY += 20; // 底部留白
    const totalHeight = currentY + padding;

    // 5. 颜色与渐变处理
    const bgColor = config.imageCardBackgroundColor || '#ffffff';
    const textColor = config.imageCardTextColor || '#2e2e30';
    const themeColor = config.imageCardThemeColor || '#fb7299';
    const outerColorStr = config.imageCardOuterColor || '#e0f2fe,#fbcfe8';
    const outerColors = outerColorStr.split(',').map(c => c.trim());

    let backgroundSvg = '';
    let borderSvg = '';

    if (outerColors.length > 1) {
        // 渐变边框
        backgroundSvg += `
        <linearGradient id="outer-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            ${outerColors.map((color, idx) => `<stop offset="${(idx / (outerColors.length - 1)) * 100}%" stop-color="${color}" />`).join('\n')}
        </linearGradient>`;
        borderSvg = `<rect width="${width}" height="${totalHeight}" rx="16" fill="url(#outer-grad)" />`;
    } else if (outerColors.length === 1 && outerColors[0]) {
        // 单色边框
        borderSvg = `<rect width="${width}" height="${totalHeight}" rx="16" fill="${outerColors[0]}" />`;
    } else {
        // 无边框
        borderSvg = `<rect width="${width}" height="${totalHeight}" rx="16" fill="${themeColor}" />`;
    }

    // 内层卡片背景
    const innerCardSvg = `<rect x="8" y="8" width="${width - 16}" height="${totalHeight - 16}" rx="12" fill="${bgColor}" />`;

    // 6. 组装 SVG
    const formattedTime = new Date(payload.timestamp * 1000).toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    });

    // 字体配置
    const infoFont = config.imageCardInfoFont || 'system-ui, sans-serif';
    const contentFont = config.imageCardContentFont || 'system-ui, sans-serif';

    // 构造 UID + 时间 + IP 的一行文本
    const metaTextParts: string[] = [];
    if (config.imageCardShowUid) {
        metaTextParts.push(`UID: ${payload.uid}`);
    }
    metaTextParts.push(`时间: ${formattedTime}`);
    if (ipLocation) {
        metaTextParts.push(`IP属地: ${ipLocation}`);
    }
    const metaText = metaTextParts.join('  |  ');

    // 右上角类型徽章宽度自适应
    const badgeText = payload.badge || '动态';
    const badgeFontSize = Math.max(9, infoFontSize - 1);
    // 估算徽章宽度：中文字符数 * badgeFontSize + 20
    const badgeWidth = badgeText.length * badgeFontSize + 20;
    const badgeHeight = badgeFontSize * 2;
    const badgeYBaseline = badgeFontSize * 1.3;

    const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${totalHeight}" viewBox="0 0 ${width} ${totalHeight}">
        <defs>
            ${backgroundSvg}
            <clipPath id="avatar-clip">
                <circle cx="${avatarX + avatarSize / 2}" cy="${avatarY + avatarSize / 2}" r="${avatarSize / 2}" />
            </clipPath>
            <clipPath id="img-clip">
                <rect rx="8" ry="8" width="100%" height="100%" />
            </clipPath>
        </defs>
        
        <!-- 边框与背景 -->
        ${borderSvg}
        ${innerCardSvg}
        
        <!-- 头部 -->
        ${avatarBase64 ? `
            <image href="${avatarBase64}" x="${avatarX}" y="${avatarY}" width="${avatarSize}" height="${avatarSize}" clip-path="url(#avatar-clip)" />
        ` : config.imageCardShowAvatar ? `
            <!-- 默认头像占位 -->
            <circle cx="${avatarX + avatarSize / 2}" cy="${avatarY + avatarSize / 2}" r="${avatarSize / 2}" fill="${themeColor}22" />
            <text x="${avatarX + avatarSize / 2}" y="${avatarY + avatarSize / 2 + (infoFontSize * 0.6)}" font-family="${infoFont}" font-size="${infoFontSize * 1.7}" font-weight="bold" fill="${themeColor}" text-anchor="middle">
                ${escapeXml(payload.authorName.slice(0, 1).toUpperCase())}
            </text>
        ` : ''}
        
        <!-- 昵称与UID/时间/IP -->
        <text x="${textStartX}" y="${avatarY + 32 + (infoFontSize - 14) * 0.5}" font-family="${infoFont}" font-size="${nicknameFontSize}" font-weight="bold" fill="${textColor}">
            ${escapeXml(payload.authorName)}
        </text>
        <text x="${textStartX}" y="${avatarY + 65 + (infoFontSize - 14) * 1.2}" font-family="${infoFont}" font-size="${metaFontSize}" fill="${textColor}99">
            ${escapeXml(metaText)}
        </text>
        
        <!-- 类型徽章 -->
        <g transform="translate(${width - padding - badgeWidth}, ${avatarY + 15})">
            <rect width="${badgeWidth}" height="${badgeHeight}" rx="6" fill="${themeColor}" />
            <text x="${badgeWidth / 2}" y="${badgeYBaseline}" font-family="${infoFont}" font-size="${badgeFontSize}" font-weight="bold" fill="#ffffff" text-anchor="middle">
                ${escapeXml(badgeText)}
            </text>
        </g>
        
        <!-- 标题 -->
        ${hasTitle ? `
            <text x="${padding}" y="${titleY}" font-family="${contentFont}" font-size="${fontSize + 2}" font-weight="bold" fill="${textColor}">
                ${escapeXml(payload.title || '')}
            </text>
        ` : ''}
        
        <!-- 正文 -->
        ${hasContent ? wrappedLines.map((line, idx) => `
            <text x="${padding}" y="${textLinesY[idx]}" font-family="${contentFont}" font-size="${fontSize}" fill="${textColor}">
                ${escapeXml(line)}
            </text>
        `).join('\n') : ''}
        
        <!-- 图片 -->
        ${imagesSvg}
        
        <!-- 底部 -->
        <text x="${padding}" y="${footerY}" font-family="${infoFont}" font-size="${footerFontSize}" fill="${textColor}88">
            BiliSub 订阅推送
        </text>
        ${config.dynamicMessageIncludeLink ? `
            <text x="${width - padding}" y="${footerY}" font-family="${infoFont}" font-size="${footerFontSize}" fill="${themeColor}" text-anchor="end">
                查看详情
            </text>
        ` : ''}
    </svg>
    `;

    const resvg = new Resvg(svg, {
        fitTo: {
            mode: 'width',
            value: width,
        },
    });

    const pngData = resvg.render();
    return pngData.asPng();
}
