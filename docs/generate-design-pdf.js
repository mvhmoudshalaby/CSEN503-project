const fs = require('node:fs');
const path = require('node:path');

const pageWidth = 595;
const pageHeight = 842;
const leftMargin = 40;
const rightMargin = 40;
const bottomMargin = 40;
const bodySize = 11;
const headingSize = 12;
const lineHeight = 12;
const tableColumnWidths = [62, 52, 52, 58, 60, 62, 58, 80];
const sourcePath = path.join(__dirname, 'DESIGN.md');
const outputPath = path.join(__dirname, 'DESIGN.pdf');

function stripFormatting(text) {
    return text.replace(/\*\*/g, '').replace(/`/g, '');
}

function characterWidth(character, font, size) {
    if (font === '/F3') {
        return size * 0.6;
    }

    if (character === ' ') {
        return size * 0.28;
    }
    if (/[MW@%]/.test(character)) {
        return size * 0.85;
    }
    if (/[A-Z]/.test(character)) {
        return size * 0.67;
    }
    if (/[a-z]/.test(character)) {
        return size * 0.53;
    }
    if (/[0-9]/.test(character)) {
        return size * 0.56;
    }
    if (/[il.,:;!'|]/.test(character)) {
        return size * 0.28;
    }
    return size * 0.52;
}

function textWidth(text, font, size) {
    return [...text].reduce(
        (width, character) =>
            width + characterWidth(character, font, size),
        0
    );
}

function wrapText(text, maxWidth, font, size, firstPrefix = '', nextPrefix = '') {
    const words = text.trim().split(/\s+/).filter(Boolean);
    const lines = [];
    let prefix = firstPrefix;
    let line = prefix;

    for (const word of words) {
        const candidate = line === prefix
            ? `${line}${word}`
            : `${line} ${word}`;

        if (textWidth(candidate, font, size) <= maxWidth) {
            line = candidate;
            continue;
        }

        if (line !== prefix) {
            lines.push(line);
            prefix = nextPrefix;
            line = `${prefix}${word}`;
            continue;
        }

        let chunk = '';
        for (const character of word) {
            if (
                chunk &&
                textWidth(`${prefix}${chunk}${character}`, font, size) >
                    maxWidth
            ) {
                lines.push(`${prefix}${chunk}`);
                prefix = nextPrefix;
                chunk = '';
            }
            chunk += character;
        }
        line = `${prefix}${chunk}`;
    }

    if (line !== prefix) {
        lines.push(line);
    }

    return lines;
}

function escapePdfText(text) {
    return text
        .replace(/\\/g, '\\\\')
        .replace(/\(/g, '\\(')
        .replace(/\)/g, '\\)');
}

function parseTableRow(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '')
        .split('|').map(cell => cell.trim());
}

function renderPage(markdown, pageNumber) {
    const commands = [];
    let y = pageHeight - 42;
    const contentWidth = pageWidth - leftMargin - rightMargin;

    function addText(text, font, size, x, baseline) {
        if (baseline < bottomMargin) {
            throw new Error(
                `Page ${pageNumber} text exceeds the bottom margin at ` +
                `${baseline.toFixed(2)} pt: ${text}`
            );
        }
        if (x + textWidth(text, font, size) > pageWidth - rightMargin) {
            throw new Error(
                `Page ${pageNumber} text exceeds the right margin: ${text}`
            );
        }

        commands.push(
            `BT ${font} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ` +
            `${baseline.toFixed(2)} Tm (${escapePdfText(text)}) Tj ET`
        );
    }

    function addWrapped(text, options = {}) {
        const font = options.font || '/F1';
        const size = options.size || bodySize;
        const x = options.x === undefined ? leftMargin : options.x;
        const maxWidth = options.maxWidth === undefined
            ? contentWidth
            : options.maxWidth;
        const lines = wrapText(
            text,
            maxWidth,
            font,
            size,
            options.firstPrefix || '',
            options.nextPrefix || ''
        );

        for (const line of lines) {
            addText(line, font, size, x, y);
            y -= lineHeight;
        }
    }

    function addTable(rows) {
        if (rows.some(row => row.length !== tableColumnWidths.length)) {
            throw new Error('Performance table must have eight columns');
        }

        const rowHeight = 18;
        let top = y - 2;
        const tableWidth = tableColumnWidths.reduce(
            (total, width) => total + width,
            0
        );
        if (leftMargin + tableWidth > pageWidth - rightMargin) {
            throw new Error('Performance table exceeds page width');
        }

        rows.forEach((row, rowIndex) => {
            const bottom = top - rowHeight;
            let x = leftMargin;

            row.forEach((cell, cellIndex) => {
                const width = tableColumnWidths[cellIndex];
                const font = rowIndex === 0 ? '/F2' : '/F1';
                if (textWidth(cell, font, bodySize) + 8 > width) {
                    throw new Error(`Table cell is too narrow: ${cell}`);
                }

                if (rowIndex === 0) {
                    commands.push(
                        `0.92 g ${x} ${bottom} ${width} ${rowHeight} re f`
                    );
                }
                commands.push(
                    `0 G 0.4 w ${x} ${bottom} ${width} ${rowHeight} re S`
                );
                commands.push('0 g');
                addText(
                    cell,
                    rowIndex === 0 ? '/F2' : '/F1',
                    bodySize,
                    x + 4,
                    bottom + 5
                );
                x += width;
            });

            top = bottom;
        });

        y = top - 10;
    }

    const lines = markdown.split(/\r?\n/);
    let inCodeBlock = false;

    for (let index = 0; index < lines.length; index += 1) {
        const rawLine = lines[index];
        const line = rawLine.trim();

        if (line.startsWith('```')) {
            inCodeBlock = !inCodeBlock;
            y -= 3;
            continue;
        }

        if (!line) {
            y -= 3;
            continue;
        }

        if (line.startsWith('|')) {
            const rows = [];
            while (index < lines.length && lines[index].trim().startsWith('|')) {
                const row = parseTableRow(lines[index]);
                if (!row.every(cell => /^[-: ]+$/.test(cell))) {
                    rows.push(row);
                }
                index += 1;
            }
            index -= 1;
            addTable(rows);
            continue;
        }

        if (inCodeBlock) {
            addWrapped(rawLine.trimEnd(), {
                font: '/F3',
                x: leftMargin + 8,
                maxWidth: contentWidth - 8
            });
            continue;
        }

        if (line.startsWith('# ')) {
            addWrapped(stripFormatting(line.slice(2)), {
                font: '/F2',
                size: headingSize
            });
            y -= 4;
            continue;
        }

        if (line.startsWith('## ')) {
            y -= 2;
            addWrapped(stripFormatting(line.slice(3)), {
                font: '/F2',
                size: headingSize
            });
            y -= 2;
            continue;
        }

        if (line.startsWith('### ')) {
            y -= 1;
            addWrapped(stripFormatting(line.slice(4)), {
                font: '/F2'
            });
            continue;
        }

        if (line.startsWith('- ')) {
            addWrapped(stripFormatting(line.slice(2)), {
                x: leftMargin + 8,
                maxWidth: contentWidth - 8,
                firstPrefix: '- ',
                nextPrefix: '  '
            });
            continue;
        }

        addWrapped(stripFormatting(line));
    }

    if (inCodeBlock) {
        throw new Error(`Page ${pageNumber} has an unclosed code block`);
    }
    if (y < bottomMargin) {
        throw new Error(`Page ${pageNumber} content exceeds the page`);
    }

    return { stream: `${commands.join('\n')}\n`, remainingSpace: y };
}

function createPdf(pageStreams) {
    const pageObjectIds = pageStreams.map((_, index) => 6 + index * 2);
    const objects = [
        null,
        '<< /Type /Catalog /Pages 2 0 R >>',
        `<< /Type /Pages /Kids [${pageObjectIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageStreams.length} >>`,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>'
    ];

    pageStreams.forEach(({ stream }, index) => {
        const pageId = pageObjectIds[index];
        const contentId = pageId + 1;
        objects[pageId] =
            `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ` +
            `${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R ` +
            `/F3 5 0 R >> >> /Contents ${contentId} 0 R >>`;
        objects[contentId] =
            `<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\n` +
            `stream\n${stream}endstream`;
    });

    let pdf = '%PDF-1.4\n% PulseChat design document\n';
    const offsets = [0];

    for (let index = 1; index < objects.length; index += 1) {
        offsets.push(Buffer.byteLength(pdf, 'ascii'));
        pdf += `${index} 0 obj\n${objects[index]}\nendobj\n`;
    }

    const xrefOffset = Buffer.byteLength(pdf, 'ascii');
    pdf += `xref\n0 ${objects.length}\n`;
    pdf += '0000000000 65535 f \n';
    for (const offset of offsets.slice(1)) {
        pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\n`;
    pdf += `startxref\n${xrefOffset}\n%%EOF\n`;
    return pdf;
}

function verifyPdf(pdf, pageCount) {
    if (!pdf.startsWith('%PDF-1.4')) {
        throw new Error('Generated file is not a PDF 1.4 document');
    }

    const actualPageCount = (pdf.match(/\/Type \/Page\b/g) || []).length;
    if (actualPageCount !== pageCount || actualPageCount > 3) {
        throw new Error(`Expected three PDF pages; found ${actualPageCount}`);
    }

    const fontSizes = [...pdf.matchAll(/\/F[123]\s+(\d+(?:\.\d+)?)\s+Tf/g)]
        .map(match => Number(match[1]));
    if (
        !fontSizes.length ||
        fontSizes.some(size => size < 11 || size > 12)
    ) {
        throw new Error('PDF text sizes must be between 11 and 12 points');
    }

    return {
        pageCount: actualPageCount,
        minimumFontSize: Math.min(...fontSizes),
        maximumFontSize: Math.max(...fontSizes)
    };
}

function main() {
    const markdown = fs.readFileSync(sourcePath, 'utf8');
    if (/[^\x00-\x7F]/.test(markdown)) {
        throw new Error('Keep PDF source text ASCII for built-in PDF fonts');
    }

    const pages = markdown.split(/^<!-- PAGE BREAK -->\s*$/m);
    if (pages.length !== 3) {
        throw new Error(`Expected three source pages; found ${pages.length}`);
    }

    const renderedPages = pages.map((page, index) =>
        renderPage(page, index + 1)
    );
    const pdf = createPdf(renderedPages);
    const verification = verifyPdf(pdf, pages.length);

    fs.writeFileSync(outputPath, Buffer.from(pdf, 'ascii'));
    console.log(
        `Generated ${path.relative(process.cwd(), outputPath)}: ` +
        `${verification.pageCount} pages; font sizes ` +
        `${verification.minimumFontSize}-${verification.maximumFontSize} pt.`
    );
}

main();
