// The rota's own page frame, apart from Green Dot's: a complete HTML
// document with its own styles, so no Green Dot font, script, manifest or
// Apple app tag ever reaches /rota. Pure.

/** HTML that is already safe to print. Everything else is escaped by `html`. */
export class Safe { constructor(readonly s: string) {} }
type Piece = Safe | string | number | null | undefined | false | Piece[]

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const print = (p: Piece): string =>
  p === null || p === undefined || p === false ? '' : Array.isArray(p) ? p.map(print).join('') : p instanceof Safe ? p.s : esc(String(p))

export function html(parts: TemplateStringsArray, ...values: Piece[]): Safe {
  return new Safe(parts.reduce((out, part, i) => out + part + (i < values.length ? print(values[i]) : ''), ''))
}

const CSS = `
:root{--teal:#24514F;--cream:#FBF3DC;--gold:#F2C14E;--call:#B03A2E;--al:#9DC3E6;--el:#A9D18E;--bh:#D5E5D0;--we:#DCE6EE;--ink:#1F2E2D;--soft:#4C5F5D;--line:#DCCFA8;--card:#FFFBEF}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--cream);color:var(--ink);font:17px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
h1,h2,h3{font-family:Georgia,"Times New Roman",serif;line-height:1.2;margin:0;text-wrap:balance}
h1{font-size:26px}h2{font-size:22px;margin:0 0 10px;color:var(--teal)}h3{font-size:18px;margin:18px 0 6px}
p{margin:0 0 10px}
header{background:var(--teal);color:#fff;padding:calc(18px + env(safe-area-inset-top)) 16px 18px}
header p{margin:4px 0 0;color:#E4EEEC}
main{max-width:640px;margin:0 auto;padding:18px 16px calc(40px + env(safe-area-inset-bottom))}
header>div{max-width:608px;margin:0 auto}
.wide main{max-width:960px}.wide header>div{max-width:928px}
section{margin:0 0 30px}
.tonight{background:var(--teal);color:#fff;border-radius:14px;padding:18px;margin-bottom:12px}
.tonight h2{color:var(--gold);font-size:18px;margin-bottom:4px}
.big{font:700 32px/1.15 Georgia,"Times New Roman",serif;margin:0}
.tonight p:last-child{margin:4px 0 0}
.pair{display:grid;gap:12px}
@media(min-width:520px){.pair{grid-template-columns:1fr 1fr}}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px}
.card h2{font-size:18px;margin-bottom:4px}
.card .big{font-size:24px}
.card p:last-child{margin-bottom:0}
.soft{color:var(--soft);font-size:15px}
ul.list{list-style:none;margin:0;padding:0}
ul.list li{display:flex;gap:12px;align-items:baseline;justify-content:space-between;padding:11px 0;border-bottom:1px solid var(--line)}
ul.list li>span:first-child{min-width:0}
.tag{display:inline-block;border-radius:6px;padding:2px 9px;font-size:15px;font-weight:600;white-space:nowrap;color:var(--ink);background:#EDE4C8}
.tag.call{background:var(--call);color:#fff}.tag.al{background:var(--al)}.tag.el{background:var(--el)}.tag.bh{background:var(--bh)}
.tag.req{border:2px dashed var(--teal)}
.tag.open{background:var(--el)}.tag.tight{background:var(--gold)}.tag.full{background:var(--ink);color:#fff}
details{border:1px solid var(--line);border-radius:12px;background:var(--card);margin:0 0 8px}
summary{min-height:52px;padding:13px 16px;cursor:pointer;font-weight:600}
details>div{padding:0 16px 8px}
.day{padding:10px 16px;border-top:1px solid var(--line);margin:0 -16px}
.day.we{background:var(--we)}.day.bh{background:var(--bh)}
.day p{margin:2px 0 0}
.day .row{display:flex;justify-content:space-between;gap:12px}
.warn{border-left:5px solid var(--call);background:#FBE9E3;padding:10px 12px;border-radius:0 8px 8px 0;margin:8px 0}
.good{border-left:5px solid var(--teal);background:#E8F0EC;padding:10px 12px;border-radius:0 8px 8px 0;margin:8px 0}
.btn{display:flex;align-items:center;justify-content:center;min-height:52px;width:100%;padding:10px 18px;border:2px solid var(--teal);border-radius:12px;background:var(--teal);color:#fff;font:600 17px/1.2 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-decoration:none;text-align:center;cursor:pointer;margin:0 0 10px}
.btn.quiet{background:transparent;color:var(--teal)}
.btn.danger{background:var(--call);border-color:var(--call)}
.btn.fit{width:auto;display:inline-flex;margin:0 8px 8px 0}
a{color:var(--teal)}
:focus-visible{outline:3px solid var(--gold);outline-offset:2px}
input,textarea{width:100%;min-height:50px;padding:11px 13px;border:2px solid var(--teal);border-radius:10px;background:#fff;color:var(--ink);font:16px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
label{display:block;font-weight:600;margin:12px 0 5px}
.btns{display:flex;flex-wrap:wrap}.lead{margin:0 0 24px}
.addr{word-break:break-all;background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px 12px;font-size:15px;margin:0 0 10px;user-select:all}
ol,ul.plain{padding-left:22px;margin:0 0 10px}li{margin-bottom:4px}
.link{display:grid;gap:14px;align-items:start}
@media(min-width:640px){.link{grid-template-columns:150px 1fr}}
.qr svg{display:block;width:150px;height:150px;background:#fff;border-radius:8px}
footer{color:var(--soft);font-size:15px;border-top:1px solid var(--line);padding-top:14px}
@media print{.noprint,header{display:none}body{background:#fff}main{max-width:none;padding:0}.qrcards{display:grid;grid-template-columns:1fr 1fr}}
.qrcards{gap:0}
.qrcard{border:1px dashed #777;padding:20px;break-inside:avoid;text-align:center}
.qrcard .qr svg{margin:10px auto;width:190px;height:190px}
`

/** Small, and every page reads properly without it. */
const JS = `
document.addEventListener('click',function(e){var b=e.target.closest('[data-copy]');if(!b)return;
var el=document.getElementById(b.getAttribute('data-copy'));var t='value' in el?el.value:el.textContent;var was=b.textContent;
function done(ok){b.textContent=ok?'Copied':'Press and hold the text to copy it';setTimeout(function(){b.textContent=was},2000)}
if(navigator.clipboard)navigator.clipboard.writeText(t).then(function(){done(true)},function(){done(false)});else done(false)});
document.addEventListener('submit',function(e){var m=e.target.getAttribute('data-confirm');if(m&&!confirm(m))e.preventDefault()});
document.addEventListener('click',function(e){if(e.target.closest('[data-print]'))print()});
var loaded=Date.now();document.addEventListener('visibilitychange',function(){
if(!document.hidden&&document.body.hasAttribute('data-fresh')&&Date.now()-loaded>6e5)location.reload()});
`

export function page(opts: { title: string; nonce: string; body: Safe; head?: Safe; wide?: boolean; fresh?: boolean }): string {
  const { title, nonce, body, head, wide, fresh } = opts
  return '<!doctype html>' + html`<html lang="en-IE"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#24514F"><title>${title}</title>
<link rel="icon" type="image/png" href="/rota/icon/192"><link rel="apple-touch-icon" href="/rota/icon/180">
${head}<style nonce="${nonce}">${new Safe(CSS)}</style></head>
<body class="${wide ? 'wide' : ''}"${fresh ? new Safe(' data-fresh') : ''}>${body}<script nonce="${nonce}">${new Safe(JS)}</script></body></html>`.s
}
