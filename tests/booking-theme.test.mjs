import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const digest=s=>createHash('sha256').update(s).digest('hex');
test('opt-in shared brand; operational content and inline scripts unchanged',()=>{
 for(const [file,bodyHash,scriptHash] of [["index.html", "5717fa09d42d77bb0c9291bbef559e435824fedb88c9a18135afd919a14ba2a0", "6df53e7153bee3032626dee43759225aa1ad9da16ef9832c4f7ab07a8d2f05be"], ["lookup/index.html", "9b6ae97eb25ad826a44e4a9b3fff0fab3c5e8af3226042b4a7a747c58ecba9b7", "d22dd35321826a0c9d2b5987296634ec5d10b0a1ed7ee8f7acecf96a2e67d167"]]){
  const h=readFileSync(new URL('../'+file,import.meta.url),'utf8').replaceAll('\r\n','\n');
  assert.match(h,/data-ww-theme-page/);assert.match(h,/shared\/brand-v1\.css/);assert.match(h,/shared\/brand-v1\.js/);
  assert.match(h,/favicon\.png/);assert.doesNotMatch(h,/shared\/navbar\./);
  assert.equal(digest(h.match(/<header class="hero">[\s\S]*?(?=<footer)/)[0]),bodyHash);
  assert.equal(digest([...h.matchAll(/<script>[\s\S]*?<\/script>/g)].at(-1)[0]),scriptHash);
 }
});
test('illustration is decorative and metadata remains canonical',()=>{
 const h=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.match(h,/<svg class="hero-forest"[^>]*aria-hidden="true"[^>]*focusable="false"/);
 assert.match(h,/<link rel="canonical" href="https:\/\/booking\.weiweipaigu\.com\/"\s*\/>/);
 assert.match(h,/id="bookingForm"/);
 assert.match(h,/id="bookingModeNote"/);
 assert.match(h,/<meta name="robots" content="noindex, follow"\s*\/>/);
});

test('booking and lookup explain waitlist contact consistently',()=>{
 const h=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const lookup=readFileSync(new URL('../lookup/index.html',import.meta.url),'utf8');
 assert.match(h,/即使活動額滿，仍可填單登記候補/);
 assert.match(h,/整組將列為備取/);
 assert.match(h,/E-mail 詢問遞補意願/);
 assert.match(lookup,/備取期間請先不要匯款；若有合適名額釋出，瑋瑋老師會優先以 E-mail 詢問遞補意願/);
});
