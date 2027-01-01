// The rota's admin screens. Pure: the server hands over what it has read.

import QRCode from 'qrcode'
import { Safe, html, page } from './html'
import { longDate, rotaChanges, type Rota } from './rota'

export interface VersionRow { id: string; publishedAt: string; issuedTo: string; live: boolean }
export interface LinkRow { name: string; url: string | null }

const qr = async (url: string) => new Safe(await QRCode.toString(url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }))

const time = (iso: string) => new Intl.DateTimeFormat('en-IE', { timeZone: 'Europe/Dublin', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))

const frame = (nonce: string, title: string, body: Safe, signedIn = false) => page({
  title, nonce, wide: true,
  body: html`<header><div><h1>${title}</h1></div></header><main>${body}${signedIn && html`<form method="post" action="/rota/admin/act"><button class="btn quiet fit noprint" name="do" value="sign-out">Sign out</button></form>`}</main>`,
})

export const messagePage = (nonce: string, title: string, text: string, back?: string): string =>
  frame(nonce, title, html`<p>${text}</p>${back && html`<a class="btn fit" href="${back}">Back</a>`}`)

export const signInPage = (nonce: string, error?: string): string => page({
  title: 'Rota admin', nonce,
  body: html`<header><div><h1>Rota admin</h1></div></header><main>${error && html`<p class="warn" role="alert">${error}</p>`}<p>Sign in with your Green Dot account.</p>
<form method="post" action="/rota/admin/session"><label for="who">Email or username</label><input id="who" name="identifier" autocomplete="username" autocapitalize="none" spellcheck="false" required>
<label for="pw">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" required><p></p><button class="btn">Sign in</button></form></main>`,
})

export async function adminHome(p: {
  nonce: string; live: Rota | null; liveId: string | null; versions: VersionRow[]; links: LinkRow[]; message: string | null; notice?: string
}): Promise<string> {
  const cards = await Promise.all(p.links.map(async (l, i) => html`<div class="card link"><div class="qr">${l.url && await qr(l.url)}</div><div><h3>${l.name}</h3>${l.url
    ? html`<div class="addr" id="link-${i}">${l.url}</div><div class="btns"><button class="btn quiet fit" type="button" data-copy="link-${i}">Copy link</button>`
    : html`<p>No link yet.</p><div class="btns">`}<form method="post" action="/rota/admin/act" ${l.url && html`data-confirm="Reset ${l.name}’s link? The old link stops working at once, and their calendar stops updating until they add the new one."`}><input type="hidden" name="name" value="${l.name}"><button class="btn quiet fit" name="do" value="reset">${l.url ? 'Reset link' : 'Make a link'}</button></form></div></div></div><p></p>`))
  return frame(p.nonce, 'Rota admin', html`${p.notice && html`<p class="good lead" role="status">${p.notice}</p>`}
<section><h2>Live now</h2>${p.live ? html`<p>On call is issued to <strong>${longDate(p.live.issuedTo)}</strong>.</p>` : html`<p>No rota is published.</p>`}</section>
<section><h2>Upload a new rota</h2><p>Use the staff issue, not the working master. You’ll see every change before anything goes live.</p>
<form method="post" action="/rota/admin/upload" enctype="multipart/form-data"><label for="file">Excel workbook (.xlsx)</label><input id="file" type="file" name="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required><p></p><button class="btn fit">Check this rota</button></form></section>
${p.message && html`<section><h2>Message for WhatsApp</h2><p>Names who is away, never why.</p><textarea id="msg" rows="10" readonly>${p.message}</textarea><p></p><button class="btn fit" type="button" data-copy="msg">Copy message</button></section>`}
<section><h2>Private links</h2><p>Each link belongs to one person. Hand over each card separately.</p>${p.links.some(l => l.url) && html`<a class="btn quiet fit" href="/rota/admin/cards">Print QR cards</a><p></p>`}${cards}</section>
<section><h2>Versions</h2>${p.versions.length === 0 ? html`<p>None yet.</p>` : html`<ul class="list">${p.versions.map(v => html`<li><span>${time(v.publishedAt)}<br><span class="soft">Issued to ${longDate(v.issuedTo)}</span></span>${v.live ? html`<span class="tag open">Live</span>` : html`<form method="post" action="/rota/admin/act"><input type="hidden" name="version" value="${v.id}"><input type="hidden" name="base" value="${p.liveId ?? ''}"><button class="btn quiet fit" name="do" value="rollback">Go back to this</button></form>`}</li>`)}</ul>`}</section>
<section><h2>Delete everything</h2><p>Deletes every version and every private link. Calendars people have added stop updating, but may keep old entries until each person removes the calendar. This can’t be undone.</p>
<form method="post" action="/rota/admin/act"><label for="sure">Type DELETE to confirm</label><input id="sure" name="sure" autocomplete="off" required><p></p><button class="btn danger fit" name="do" value="delete-all">Delete all rota data</button></form></section>`, true)
}

export const problemsPage = (nonce: string, problems: string[]): string =>
  frame(nonce, 'This rota can’t be published', html`<p>Nothing has changed. Fix ${problems.length === 1 ? 'this' : 'these'} in Excel, then upload it again.</p><ul class="plain">${problems.slice(0, 200).map(x => html`<li>${x}</li>`)}</ul>${problems.length > 200 && html`<p>And ${problems.length - 200} more.</p>`}<a class="btn fit" href="/rota/admin">Back</a>`)

export function previewPage(p: { nonce: string; draft: Rota; live: Rota | null; draftId: string; liveId: string | null; warnings: string[]; notes: string[]; stale?: boolean }): string {
  const changes = rotaChanges(p.live, p.draft)
  return frame(p.nonce, 'Check before publishing', html`${p.stale && html`<p class="warn" role="alert">Another version went live while you were looking at this. The changes below are now measured against that one. Check them again.</p>`}
<p class="good lead"><strong>The workbook passed every check.</strong> On call is issued to ${longDate(p.draft.issuedTo)}. Nothing is live yet.</p>
${p.warnings.length > 0 && html`<section><h2>Worth a look (${p.warnings.length})</h2><ul class="plain">${p.warnings.map(w => html`<li>${w}</li>`)}</ul></section>`}
${p.notes.length > 0 && html`<section><h2>Left out</h2><ul class="plain">${p.notes.map(w => html`<li>${w}</li>`)}</ul></section>`}
<section><h2>${p.live ? `Changes (${changes.length})` : 'Changes'}</h2>${!p.live ? html`<p>This is the first version, so there is nothing to compare it with.</p>` : changes.length === 0 ? html`<p>Nothing is different from the live version.</p>` : html`<ul class="list">${changes.map(c => html`<li><span>${c.text}</span></li>`)}</ul>`}</section>
<form method="post" action="/rota/admin/act"><input type="hidden" name="version" value="${p.draftId}"><input type="hidden" name="base" value="${p.liveId ?? ''}"><button class="btn fit" name="do" value="publish">Publish this rota</button><a class="btn quiet fit" href="/rota/admin">Cancel</a></form>`, true)
}

export async function cardsPage(nonce: string, links: LinkRow[]): Promise<string> {
  const cards = await Promise.all(links.filter(l => l.url).map(async l => html`<div class="qrcard"><h2>${l.name}</h2><p>Your cardiology rota</p><div class="qr">${await qr(l.url!)}</div><p>Scan with your phone’s camera, then use the page to add your calls to your calendar.</p><p class="soft">This code is private to you. Don’t share it.</p></div>`))
  return frame(nonce, 'QR cards', html`<p class="noprint">Cut along the dashed lines and hand each card over separately.</p><p class="noprint"><button class="btn fit" type="button" data-print>Print</button><a class="btn quiet fit" href="/rota/admin">Back</a></p><div class="qrcards">${cards}</div>`)
}
