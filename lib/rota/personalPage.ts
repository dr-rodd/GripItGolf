// A registrar's own page, phone first. Pure: handed the rota, who, and today.

import { html, page, type Safe } from './html'
import { holidayName } from './ical'
import {
  CELL_LABEL, addDays, callRuns, consultantLine, dateRange, daysBetween, fortnightEnd, fortnightOn, isAway,
  isProvisional, isWeekend, leaveFinder, leaveRuns, longDate, monthTitle, shortDate,
  type Fortnight, type LeaveDay, type Rota, type Run,
} from './rota'

export type Phone = 'iphone' | 'android' | 'other'
export const phoneOf = (ua: string | null): Phone =>
  /iPhone|iPad|iPod/.test(ua ?? '') ? 'iphone' : /Android/.test(ua ?? '') ? 'android' : 'other'

const TAG: Record<Run['kind'], string> = { call: 'call', al: 'al', al_req: 'al req', el: 'el', el_req: 'el req', away: '' }
const tag = (r: Run) => html`<span class="tag ${TAG[r.kind]}">${CELL_LABEL[r.kind]}</span>`

function groupBy<T>(items: readonly T[], key: (t: T) => string): [string, T[]][] {
  const out = new Map<string, T[]>()
  for (const i of items) out.set(key(i), [...(out.get(key(i)) ?? []), i])
  return [...out]
}

function tonight(r: Rota, today: string): Safe {
  const d = r.days.find(x => x.date === today)
  const i = d ? d.cells.indexOf('call') : -1
  return html`<div class="tonight"><h2>On call tonight</h2>${i >= 0
    ? html`<p class="big">${r.names[i]}</p><p>${d!.consultant ? `Consultant: ${d!.consultant}` : 'No consultant given'} · ${shortDate(today)}</p>`
    : html`<p class="big">Not issued yet</p><p>${shortDate(today)}</p>`}</div>`
}

function nextCall(r: Rota, who: number, today: string): Safe {
  const run = callRuns(r, who).find(c => c.end >= today)
  if (!run) return html`<div class="card"><h2>My next call</h2><p class="big">None issued</p><p class="soft">On call is issued to ${longDate(r.issuedTo)}.</p></div>`
  const n = daysBetween(today, run.start)
  const when = n <= 0 ? 'You’re on call today' : n === 1 ? 'Tomorrow' : `In ${n} days`
  const consultants = consultantLine(run)
  return html`<div class="card"><h2>My next call</h2><p class="big">${when}</p><p>${dateRange(run.start, run.end)}</p>${consultants && html`<p class="soft">Consultant: ${consultants}</p>`}</div>`
}

function myRole(r: Rota, who: number, today: string): Safe {
  const now = fortnightOn(r, today)
  const next = r.fortnights.find(f => f.start > today) ?? null
  const prov = (f: Fortnight) => (isProvisional(r, f) ? ' (provisional)' : '')
  return html`<div class="card"><h2>My role this fortnight</h2><p class="big">${now ? now.roles[who] + prov(now) : 'Not on this rota'}</p>${now && html`<p class="soft">Until ${shortDate(fortnightEnd(now))}</p>`}${next && html`<p>Next: <strong>${next.roles[who]}${prov(next)}</strong>, from ${shortDate(next.start)}</p>`}</div>`
}

function upcoming(r: Rota, who: number, today: string): Safe {
  const runs = [...callRuns(r, who), ...leaveRuns(r, who)].filter(x => x.end >= today).sort((a, b) => a.start.localeCompare(b.start))
  return html`<section><h2>My upcoming calls and leave</h2>${runs.length === 0 && html`<p>Nothing to come on this rota.</p>`}${groupBy(runs, x => monthTitle(x.start)).map(([m, list]) =>
    html`<h3>${m}</h3><ul class="list">${list.map(x => html`<li><span>${dateRange(x.start, x.end)}</span>${tag(x)}</li>`)}</ul>`)}</section>`
}

function team(r: Rota, today: string): Safe {
  const days = r.days.filter(d => d.date >= today)
  return html`<section><h2>Whole team</h2><p class="soft">Who is on call and who is away. Away includes leave that is only requested.</p>${groupBy(days, d => monthTitle(d.date)).map(([m, list], i) =>
    html`<details${i === 0 && html` open`}><summary>${m}</summary><div>${list.map(d => {
      const on = d.cells.indexOf('call')
      const away = r.names.filter((_, j) => isAway(d.cells[j]))
      return html`<div class="day ${d.holiday ? 'bh' : isWeekend(d.date) ? 'we' : ''}"><div class="row"><strong>${shortDate(d.date)}${d.date === today && ' (today)'}</strong><span>${on >= 0 ? html`On call: <strong>${r.names[on]}</strong>${d.consultant && ` (${d.consultant})`}` : 'On call not issued'}</span></div>${d.holiday && html`<p>${holidayName(d.holiday)}</p>`}${away.length > 0 && html`<p class="soft">Away: ${away.join(', ')}</p>`}</div>`
    })}</div></details>`)}</section>`
}

const ROOM = { open: 'Open', tight: 'Tight', full: 'Full' } as const

function finder(r: Rota, who: number, today: string): Safe {
  const days = leaveFinder(r, who, today)
  const inFortnight = (d: LeaveDay) => fortnightOn(r, d.date)?.start ?? ''
  return html`<section><h2>Leave finder</h2><p class="soft">Weekdays after ${longDate(r.issuedTo)}, the last issued on-call date. Open: nobody away. Tight: 1 or 2 away. Full: 3 or more.</p>${days.length === 0 && html`<p>There are no dates left to show on this rota.</p>`}${groupBy(days, inFortnight).map(([start, list]) => {
    const warning = list[0].warning
    return html`<details><summary>${dateRange(start, addDays(start, 13))}${warning && ` · you’re in ${warning}`}</summary><div>${warning && html`<p class="warn"><strong>Check first:</strong> you’re in ${warning} this fortnight, so leave is harder to cover.</p>`}<ul class="list">${list.map(d =>
      html`<li><span>${shortDate(d.date)}${d.holiday && `, ${holidayName(d.holiday).replace(/^B/, 'b')}`}</span><span class="tag ${d.room}">${ROOM[d.room]}${d.away > 0 && `, ${d.away} away`}</span></li>`)}</ul></div></details>`
  })}</section>`
}

function calendar(feed: string, phone: Phone): Safe {
  const webcal = feed.replace(/^https?:/, 'webcal:')
  const google = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`
  const iphone = html`<a class="btn ${phone === 'android' && 'quiet'}" href="${webcal}">Add to iPhone calendar</a>`
  const android = html`<a class="btn ${phone === 'iphone' && 'quiet'}" href="${google}" target="_blank" rel="noopener noreferrer">Add to Google Calendar</a>`
  return html`<section><h2>Add to my calendar</h2><p>Adds your calls, roles, leave and bank holidays, and keeps them up to date.</p>${phone === 'android' ? [android, iphone] : [iphone, android]}
<p><strong>If Google Calendar doesn’t add it:</strong> on a computer, open Google Calendar, then Other calendars → From URL, and paste this address.</p>
<div class="addr" id="feed">${feed}</div><button class="btn quiet" type="button" data-copy="feed">Copy the address</button>
<p class="soft">Google can take a day to show a change. Same-day swaps are confirmed by message.</p>
<p class="soft">Your phone’s own calendar widget will show your calls once you’ve added the calendar.</p></section>`
}

function homeScreen(phone: Phone): Safe {
  const iphone = html`<ol><li>Open this page in Safari.</li><li>Tap Share (the square with an arrow).</li><li>Tap Add to Home Screen, then Add.</li></ol>`
  const android = html`<ol><li>Open this page in Chrome.</li><li>Tap the menu (three dots).</li><li>Tap Add to Home screen.</li></ol>`
  return html`<section><h2>Keep this page on your phone</h2>${phone === 'iphone' ? iphone : phone === 'android' ? android : html`<h3>iPhone</h3>${iphone}<h3>Android</h3>${android}`}</section>`
}

export interface PersonalInput {
  rota: Rota | null; name: string; today: string; publishedOn: string | null
  feedUrl: string; manifestPath: string; phone: Phone; nonce: string
}

export function personalPage(p: PersonalInput): string {
  const { rota: r } = p
  const who = r ? r.names.indexOf(p.name) : -1
  const head = html`<link rel="manifest" href="${p.manifestPath}"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Cardio Rota">`
  const body = html`<header><div><h1>${p.name}’s rota</h1><p>Cardiology registrars</p></div></header><main>${r && who >= 0
    ? [
      html`<section>${tonight(r, p.today)}<div class="pair">${nextCall(r, who, p.today)}${myRole(r, who, p.today)}</div></section>`,
      upcoming(r, who, p.today), team(r, p.today), finder(r, who, p.today), calendar(p.feedUrl, p.phone), homeScreen(p.phone),
    ]
    : html`<p>No rota has been published for you yet. This link will show it when it is.</p>`}
<footer><p>${p.publishedOn ? `Rota updated on ${longDate(p.publishedOn)}` : 'Not published yet'}</p><p>This link is private to you. Don’t share it. If it gets out, ask for a new one.</p></footer></main>`
  return page({ title: 'Cardio Rota', nonce: p.nonce, head, body, fresh: true })
}

export function personalManifest(token: string) {
  const home = `/rota/p/${token}`
  return {
    name: 'Cardio Rota', short_name: 'Cardio Rota', id: home, start_url: home, scope: home,
    display: 'standalone', background_color: '#FBF3DC', theme_color: '#24514F',
    icons: [
      { src: '/rota/icon/192', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/rota/icon/512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/rota/icon/512', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
