import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(FRONTEND_DIR, 'src');

function walk(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  list.forEach((file) => {
    const full = path.join(dir, file);
    const stat = fs.statSync(full);
    if (stat && stat.isDirectory()) {
      results = results.concat(walk(full));
    } else if (/\.(tsx|jsx|ts)$/.test(file) && !file.endsWith('.d.ts')) {
      results.push(full);
    }
  });
  return results;
}

const files = walk(SRC_DIR);

const SLOP_CHECKS = [
  // 1. Tells Wave 1
  { name: 'violet-indigo-palette', regex: /(from|to|via)-(purple|violet|indigo)-\d+/, ignore: [/AtlasDesignSystem/] },
  { name: 'gradient-text', regex: /(bg-clip-text\s+text-transparent|text-transparent\s+bg-clip-text)/, ignore: [/AtlasDesignSystem/] },
  { name: 'emoji-chrome', regex: /(?:>|'|"|`)[^<]*[🔥🚀✨⭐🎉⛵🏖️🎯💡🧭🛡️]/, ignore: [/adminMockData/, /mockData/, /AtlasDesignSystem/, /flowLogger/, /MessagesPopup/, /Inbox/, /VendorMessages/] },

  // 2. Tells Wave 2
  { name: 'redundant-sync-status', regex: /(Đã đồng bộ|Đã xác thực tài khoản|Cảng vụ trực tuyến|Hệ thống trực tuyến|●\s*Đã duyệt|●\s*Đã xác minh|●\s*live)/i, ignore: [/Auth/, /adminMockData/] },
  { name: 'fake-status-dot', regex: /bg-(emerald|green)-500[^"'\n]*rounded-full[^"'\n]*animate-pulse/ },
  { name: 'decorative-trust-chips', regex: /(?:Bảo hiểm Bảo Việt \d+M|Chuẩn cứu sinh SOLAS|Hiệp hội Du lịch ĐN|Bao Viet \d+M Insurance|SOLAS Rescue Standard)/i, ignore: [/LegalPolicyPage/, /adminMockData/] },

  // 3. Tells Wave 3 & 4
  { name: 'performative-labels', regex: /(Field notes|Quietly trusted by|On our desks|Góc nhìn chuyên gia|Lời khuyên từ chuyên gia)/i },
  { name: 'micro-labels', regex: /(text-xs|text-\[1[012]px\])[^"'\n]*\b(uppercase\s+tracking-wide[rst]*|tracking-wide[rst]*\s+uppercase)\b/ },
  { name: 'decorative-numbering', regex: /(?:>|'|"|`)\s*0[1-9]\s*\/\s*0[1-9]/ },

  // 4. Structural & Copy
  { name: 'banned-vi-slop', regex: /(bản giao hưởng|bức tranh đa sắc|chạm vào sóng|hành trình chữa lành|khoảng thở|nâng tầm trải nghiệm|đánh thức mọi giác quan|được mệnh danh là|an toàn, nhanh chóng và tiện lợi|đắm mình, khám phá và tận hưởng|trong nhịp sống bận rộn|viên ngọc quý)/i },
  { name: 'banned-en-buzzwords', regex: /(?:>|'|"|`)\s*(?:a\s+|an\s+|the\s+)?\b(supercharge|blazing fast|next-generation|all-in-one|seamless|elevate|cutting-edge|unleash)\b/i, ignore: [/LegalPolicyPage/] },
  { name: 'the-correction-copout', regex: /(không chỉ là\s+[^,]+,\s*mà là|not just\s+[^,]+,\s*it['’]?s)/i },
  { name: 'tricolon-slogans', regex: /(Nhanh chóng\.\s*Đơn giản\.\s*An toàn|Plan\.\s*Build\.\s*Ship)/i },
  { name: 'code-boilerplate-parentheses', regex: /(?:>|'|"|`)\s*\((?:SHARED|PRIVATE|PRICING OPTIONS|WAIVER)\)/i },

  // 5. Motion & Craft Floor
  { name: 'bounce-easing', regex: /\banimate-bounce\b/ },
  { name: 'theatrical-card-hover', regex: /(?:rounded-2xl|rounded-xl)[^"'\n]*\b(hover:scale-105|hover:scale-\[1\.03\]|scale-\[1\.02\])\b/ },
  { name: 'thick-side-borders', regex: /\b(border-l-4|border-l-8|border-r-4|border-r-8)\b/, ignore: [/AtlasDesignSystem/] },
  { name: 'metric-subtext-filler', regex: /(Thang điểm 5\.0 tối đa|Từ các đơn hoàn thành|Đã chốt số liệu)/i },
  { name: 'patronizing-instructions', regex: /(Hướng dẫn soát vé bến bãi:|Hướng dẫn thao tác cơ bản:)/i },
  { name: 'redundant-header-subtitles', regex: /(Cấu hình các ca vận hành biển, quản lý tồn chỗ|Quản lý danh sách tour)/i },
];

console.log(`\n🔍 [FULL CODEBASE SLOP AUDIT] Auditing ${files.length} files across src/...\n`);

let totalViolations = 0;
let violationsByRule = {};

files.forEach((file) => {
  const relPath = path.relative(SRC_DIR, file).replace(/\\/g, '/');
  const content = fs.readFileSync(file, 'utf-8');
  const lines = content.split('\n');

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) return;

    for (const check of SLOP_CHECKS) {
      if (check.ignore && check.ignore.some((p) => p.test(relPath))) continue;

      if (check.regex.test(line)) {
        totalViolations++;
        violationsByRule[check.name] = (violationsByRule[check.name] || 0) + 1;
        console.log(`[VIOLATION: ${check.name}] src/${relPath}:${idx + 1}`);
        console.log(`   > ${trimmed.slice(0, 100)}`);
      }
    }
  });
});

console.log('\n----------------------------------------');
console.log(`Total Violations Found: ${totalViolations}`);
console.log('Breakdown by Rule:', JSON.stringify(violationsByRule, null, 2));
console.log('----------------------------------------\n');

if (totalViolations > 0) {
  process.exit(1);
} else {
  console.log('✅ ALL SRC FILES 100% CLEAN OF AI-SLOP VIOLATIONS!\n');
  process.exit(0);
}
