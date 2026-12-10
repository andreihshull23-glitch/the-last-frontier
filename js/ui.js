// Everything that is not the 3D view: the title, hiring, the panels that open
// at shop counters and people in Mercy, briefings, results, pause and settings.
// Full screens render into #ui; panels render into #panel above the town.

import { createTitleScroll } from './titlescroll.js';
import * as R from './rules.js';
import { PAD_ACTIONS } from './gamepad.js';
import { SHORTCUTS } from './content.js';
import { DECK_TALK, DECK_ASK } from './content.js';
import { PLUGINS, GEAR, SUPPLIES, INVESTMENTS, TRAITS, FACTIONS, GUNS, GUN_ORDER, UPGRADES, gunStats, SHOPS, TALK, ASK, CRAWL, LOGS, CHAPTERS, AMMO, PROLOGUE, HERO, WARDEN, ELITES, ROUTE, ATM,
  CONTRABAND, SECTIONS, NETWORK, INVESTIGATIONS, REGISTRY, SYSTEMS, RELICS, RUN_EVENTS, MEMORY } from './content.js';

const RUNS_SHOWN = R.RUNS_CAP;
/**
 * The loadout picker: the gun that goes down beside the sidearm on every trip. `attr` is the button's action attribute
 * (`data-act` on a screen, `data-p` in a panel).
 */
function loadoutBlock(camp, attr) {
  const cur = R.loadoutOf(camp), pool = R.gunPool(camp);
  if (!cur) return '';
  return `<div class="loadout"><p class="eyebrow">Loadout</p>
    <p>You go down with the sidearm and the <strong>${GUNS[cur].name.toLowerCase()}</strong>, loaded, with spare rounds. Guns you find on the way come on top of it. If you go down, it costs nothing: it stays unlocked.</p>
    <div class="row">${pool.map((g) => `<button class="btn ghost small${g === cur ? ' on' : ''}" ${attr}="loadout" data-id="${g}" aria-pressed="${g === cur}">${GUNS[g].name}</button>`).join('')}</div></div>`;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const signed = (n) => (n > 0 ? `+${n}` : String(n));

export function createUI(root, panelEl, api) {
  let screen = null;
  let panel = null;
  let data = {};
  let pdata = {};
  let notice = '';
  let confirmNew = false;

  const c = () => api.campaign();
  const titleScroll = createTitleScroll();

  // ---------------------------------------------------------------- full screens
  // The interface has three moods (see the design system in index.html): the deck's warm Bebop,
  // the tower's cold WARDEN glass, and the Registry's grey for a death.
  const SCREEN_MOOD = { lift: 'tower', route: 'tower', cargo: 'tower', crawl: '' };
  const screenMood = () => (screen === 'results' ? (data.summary?.outcome === 'died' ? 'reg' : 'deck') : SCREEN_MOOD[screen] ?? 'deck');
  let freshScreen = false;

  function show(name, d = {}) {
    if (name === 'title') titleScroll.start(root); else titleScroll.stop();
    screen = name;
    data = d;
    notice = '';
    confirmNew = false;
    freshScreen = true;
    root.hidden = false;
    const mood = screenMood();
    root.className = [name === 'title' || name === 'loading' ? 'over-town' : name === 'crawl' ? 'crawling' : '', mood ? `mood-${mood}` : ''].filter(Boolean).join(' ');
    render();
    root.scrollTop = 0;
    // a controller presses whatever has focus: on the crawl that is Skip
    if (name === 'crawl') root.querySelector('.crawl-skip')?.focus({ preventScroll: true });
  }
  function hide() { titleScroll.stop(); screen = null; root.hidden = true; root.innerHTML = ''; }
  function flash(msg) { notice = msg; if (panel) renderPanel(); else render(); }

  function render() {
    if (!screen) return;
    const fn = SCREENS[screen];
    const mood = screenMood();
    // the entrance animation plays once, when the screen opens, not on every re-render
    const cls = `screen ${screen}-screen${mood ? ` mood-${mood}` : ''}${freshScreen ? ' is-new' : ''}`;
    freshScreen = false;
    root.innerHTML = `<div class="${cls}">${notice ? `<p class="notice" role="status">${esc(notice)}</p>` : ''}${fn ? fn() : ''}</div>`;
  }

  const saveLine = () => {
    const st = api.saveStatus();
    if (st.cloud) return 'Saved to your account. Play on any device.';
    if (st.local) return 'Saved in this browser only.';
    return 'Saving is unavailable here. Progress lasts until you close the page.';
  };

  const SCREENS = {
    // in the freight lift between levels: the shaft going by, a floor counter, the job's name
    lift() {
      return `<section class="lift-shaft" aria-label="Freight lift, going down">
        <div class="shaft"><div class="shaft-walls"></div><div class="car"><div class="car-gate"></div><div class="car-lamp"></div></div></div>
        <div class="lift-copy">
          <p class="eyebrow">Freight lift · going down</p>
          <p class="lift-level"><span class="lift-count"></span></p>
          <h2 class="lift-job">${esc(data.label || '')}</h2>
          <p class="muted">Keys and pad are locked while the car moves.</p>
        </div>
      </section>`;
    },
    loading() {
      const pct = Math.round((data.progress ?? 0) * 100);
      return `<section class="title-copy">
        <p class="eyebrow">A cyberpunk roguelike</p>
        <h1 class="title">UNLISTED</h1>
        <p class="lede">${data.error ? esc(data.error) : 'Booting Mercy Deck…'}</p>
        <div class="loadbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>
      </section>`;
    },
    crawl() {
      return `<div class="crawl-sky" aria-hidden="true"></div>
        <div class="crawl-view" role="region" aria-label="The story so far">
          <div class="crawl"><div class="crawl-text">
            <p class="crawl-kicker">${esc(CRAWL.kicker)}</p>
            <h1 class="crawl-title">${esc(CRAWL.title)}</h1>
            ${CRAWL.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
          </div></div>
        </div>
        <button class="btn ghost small crawl-skip" data-act="crawl-done">Skip<span class="btn-sub">any key</span></button>`;
    },
    title() {
      const camp = c();
      const ch = camp?.character;
      let cont = '';
      if (camp) {
        const sub = data.resume ? 'Back to the run in progress'
          : R.needsSuccessor(camp) ? 'Back on the deck'
            : `${esc(ch.name)} · ${R.storyDone(camp) ? 'story finished' : `chapter ${camp.chapter + 1} of ${CHAPTERS.length}`} · ¢${camp.cash}`;
        cont = `<button class="btn" data-act="continue">Continue<span class="btn-sub">${sub}</span></button>`;
      }
      return `<section class="title-copy">
        <p class="eyebrow">A cyberpunk roguelike</p>
        <h1 class="title">UNLISTED</h1>
        <p class="lede">A sealed tower that feeds its own people to something under the foundations. One freight lift going down. Take it a stratum deeper every trip, come back up with what you can carry, and break what is at the bottom.</p>
        <div class="actions">
          ${cont}
          <button class="btn ${camp ? 'ghost' : ''}" data-act="new">${camp ? 'New campaign' : 'Jack in'}${camp ? '' : '<span class="btn-sub">Start a new campaign</span>'}</button>
          <button class="btn ghost" data-act="howto">How to play</button>
          <button class="btn ghost" data-act="crawl">The story</button>
          <button class="btn ghost" data-act="settings">Settings</button>
        </div>
        ${confirmNew ? `<div class="confirm"><p><strong>Start over?</strong> This erases the campaign: creds, plug-ins, unlocked guns, the deck and the story.</p>
          <div class="row"><button class="btn danger" data-act="new-yes">Erase and start over</button><button class="btn ghost" data-act="new-no">Keep playing</button></div></div>` : ''}
        <p class="save-note"><span>${esc(saveLine())}</span>${data.migrated ? '<span>Your earlier campaign was carried over: creds, deck and story progress.</span>' : ''}</p>
      </section>`;
    },
    howto() {
      return `<section class="result">
        <p class="eyebrow">How to play</p>
        <h1 class="h-screen">Go down. Come back up.</h1>
        <div class="rules">
          <div><h3>The descent</h3><p>The Spire is three strata deep: the Stacks, Site 9 and the Works, the Hollow. Take the freight lift at the west end of Mercy Deck and pick a stratum. Each trip goes down one.</p></div>
          <div><h3>Lift stops</h3><p>At every stop you pick a door: the story's next chapter (when it is in this stratum), a fight, an elite floor (harder, pays a relic), or a safehouse. The last floor is the stratum's boss. Beat it and the lift opens the next stratum down.</p></div>
          <div><h3>A floor</h3><p>Do what the floor needs, then reach the lift and hold still in the circle. Then go deeper, or ride back up with what you carry. Finds only count once they are up on the deck.</p></div>
          <div><h3>Going down</h3><p>If you drop, the recovery crews drag you back up. Lost: the trip's finds, the kit you wore, the creds on you. Kept: what is in the ATM, plug-ins, unlocked guns, the strata you have opened, and every chapter you finished on the way. If a person put you down, they keep your kit and your creds and become a bounty.</p></div>
          <div><h3>WARDEN</h3><p>It watches how you fight, sends what counters it, and remembers between trips. The customs clerk can scrub its file.</p></div>
          <div><h3>Jack spikes</h3><p>A single-use plug: jam one into a machine, a turret or a tower system in your sights (T) and it takes you for staff. One spike, gone. You carry three at most. Hattie sells them, caches hold one now and then, dead Meridian machines sometimes still have one in the port. Anything a spike does can be done by hand, with the power, or in a lockdown: slower, louder.</p></div>
          <div><h3>Plug-ins</h3><p>Second-hand, off dead machines. Carry one home (or chute it) and Doc Merritt fits it at the clinic. You have one socket; Doc's splice bench adds a second. Every plug-in costs you something: read the drawback before you let him near you.</p></div>
          <div><h3>Fighting</h3><p>Every enemy shows where its attack will land before it lands: a cone, a line or a circle on the ground. Step out, or roll through with Space. An aimed shot staggers most enemies out of a wind-up.</p></div>
          <div><h3>Machines</h3><p>Meridian's robots take more punishment than people. Energy weapons hit them much harder, and the arc caster locks them up for a moment.</p></div>
          <div><h3>Guns</h3><p>You go down with the sidearm and your loadout: one unlocked gun, picked at Tess's gun counter or at the first lift stop. Every floor has a weapons cache on the way to the job (amber beam, marked on the HUD) with a gun in it, and gunhands and troopers sometimes drop theirs. Found guns last the trip. Unlocking a gun at the counter puts it in the caches.</p></div>
          <div><h3>Quiet</h3><p>Enemies see in a cone and hear gunfire, sprinting and explosions. A ring over a head is suspicion filling. Scouts fire flares: kill them first.</p></div>
        </div>
        <table class="keys"><caption class="muted">Keyboard and mouse. On a phone the buttons are on screen.</caption>
          <tr><th>Move</th><td>W A S D</td><th>Look</th><td>Mouse (click once to take the mouse, Esc lets go)</td></tr>
          <tr><th>Sprint</th><td>Shift</td><th>Dodge roll</th><td>Space</td></tr>
          <tr><th>Fire</th><td>Left click (hold to keep firing)</td><th>Alt fire</th><td>Right click or F: fan the sidearm, both barrels, or an overcharged bolt</td></tr>
          <tr><th>Guns</th><td>1 to 7, mouse wheel or X</td><th>Reload</th><td>R</td></tr>
          <tr><th>Journal</th><td>J: the story so far and what to do next</td><th></th><td></td></tr>
          <tr><th>Charge</th><td>G (lands where you aim)</td><th>Dressing</th><td>Q</td></tr>
          <tr><th>Use / talk</th><td>E (hold for caches)</td><th>Map</th><td>M or Tab</td></tr>
          <tr><th>Menu</th><td>Esc or P</td><th>Jack spike</th><td>T: override what is in your sights</td></tr>
        </table>
        <button class="btn" data-act="back">Back</button>
      </section>`;
    },
    hire() {
      const camp = c();
      const last = camp.fallen[camp.fallen.length - 1];
      const first = camp.fallen.length === 0;
      return `<section class="result hire">
        <p class="eyebrow">Mercy Deck, level 12</p>
        <h1 class="h-screen">Choose your first plug-in</h1>
        ${first
    ? `<p class="lede">You are ${esc(HERO.name)}. ${esc(HERO.bio)} Doc Merritt has three plug-ins in a drawer, none of them new, and one socket in the back of your neck. Pick one. The good ones come off dead machines, if you can get them home.</p>`
    : `<div class="memory"><p><strong>${esc(last.name)}</strong> was killed by ${esc(last.killedBy)}.</p>
       <p class="muted">Kept: ¢${camp.cash} in the bank, ${camp.armory.guns.length ? camp.armory.guns.map((g) => GUNS[g].name.toLowerCase()).join(' and ') + ', ' : ''}the deck and the story so far. Lost: their kit and everything they carried.${camp.bounty ? ` ${esc(camp.bounty.name)} is wearing that kit now. There is a bounty on the board.` : ''}</p></div>`}
        <div class="candidates">${(camp.candidates ?? []).map((k, i) => `<article class="candidate">
          <p class="eyebrow">Plug-in</p>
          <h3>${esc(TRAITS[k.trait].name)}</h3>
          <p class="trait-desc">${esc(TRAITS[k.trait].desc)}</p>
          <p class="trait-desc muted">Drawback: ${esc(TRAITS[k.trait].drawback)}</p>
          <button class="btn" data-act="hire" data-i="${i}">Fit this one</button>
        </article>`).join('')}</div>
        ${first ? `<div class="prologue"><p class="eyebrow">The story so far</p>${PROLOGUE.map((p) => `<p><strong>${esc(p.title)}.</strong> ${esc(p.text)}</p>`).join('')}</div>` : ''}
      </section>`;
    },
    // a lift stop on a trip: the doors to the next floor, and the way back up
    route() {
      const r = data.route, S = ROUTE.strata[r.st];
      return `<section class="result route">
        <p class="eyebrow">${esc(S.name)} · ${esc(S.depth)} · lift stop ${r.f + 1} of ${S.picks + 1}</p>
        <h1 class="result-head">${r.f === 0 ? 'Going down' : 'Next floor'}</h1>
        ${r.cleared ? `<p class="lede">${r.cleared} floor${r.cleared === 1 ? '' : 's'} cleared${r.storyDone.length ? `, ${r.storyDone.length} chapter${r.storyDone.length === 1 ? '' : 's'}` : ''}. What you carry is only yours if you get it back up.</p>` : `<p class="lede">${esc(S.blurb)}</p>`}
        ${r.f === 0 && r.scout ? `<p class="scout">${esc(r.scout)}</p>` : ''}
        ${r.f === 0 && r.memory?.length ? `<p class="scout">The stratum remembers: ${esc(r.memory.map((k) => MEMORY.notes[k]).filter(Boolean).join(' '))}</p>` : ''}
        ${r.events?.length ? `<p class="muted">On this trip: ${esc(r.events.map((k) => RUN_EVENTS[k]?.name).filter(Boolean).join(' · '))}.</p>` : ''}
        ${r.f === 0 && (r.assist?.length || r.relics?.length) ? `<p class="muted">The Network: ${esc([...(r.assist || []).filter((k) => k !== 'relic').map((k) => NETWORK[k]?.name), ...(r.relics || []).map((k) => `${RELICS[k]?.name} waiting at the lift`)].filter(Boolean).join(' · '))}.</p>` : ''}
        ${shortcutNote(c(), r)}
        ${r.f === 0 ? loadoutBlock(c(), 'data-act') : ''}
        <div class="doors">${data.options.map((o, i) => `<button class="door door-${o.kind}" data-act="door" data-i="${i}">
          <span class="tag">${esc(o.tag)}</span><strong>${esc(o.title)}</strong><span class="brief">${esc(o.brief)}</span><span class="reward">${esc(o.reward)}</span></button>`).join('')}</div>
        ${data.canGoUp ? '<button class="btn ghost" data-act="goup">Ride back up to Mercy Deck<span class="btn-sub">Keep what you carry; the stratum stays as it was</span></button>' : ''}
      </section>`;
    },
    // more found than the lift will carry: pick what goes up (the best value for the space is pre-ticked)
    cargo() {
      const C = data.cargo, room = C.capacity - C.reserved;
      data.take = data.take || C.offer.map((o) => Boolean(o.take));
      const used = C.offer.reduce((a, o, i) => a + (data.take[i] ? o.bulk : 0), 0);
      const value = C.offer.reduce((a, o, i) => a + (data.take[i] ? o.value : 0), 0);
      return `<section class="result cargo">
        <p class="eyebrow">At the lift</p>
        <h1 class="result-head">Too much to carry</h1>
        <p class="lede">The lift takes ${room} of cargo${C.reserved ? ` (the job's own load already takes ${C.reserved})` : ''}. Pick what goes up; the rest stays here.</p>
        <p class="cargo-total ${used > room ? 'bad' : 'good'}">${used}/${room} cargo · ¢${value}</p>
        <div class="cargo-list">${C.offer.map((o, i) => `<button class="cargo-item ${data.take[i] ? 'on' : ''} ${o.contraband ? 'contra' : ''}" data-act="cargo-toggle" data-i="${i}">
          <span class="tick">${data.take[i] ? '■' : '□'}</span><span class="name">${esc(o.name)}${o.contraband ? '<span class="contra-tag">contraband</span>' : o.plugin ? '<span class="contra-tag">plug-in</span>' : ''}</span><span class="bulk">${'▮'.repeat(o.bulk)}</span><span class="val">¢${o.value}</span></button>`).join('')}</div>
        <button class="btn" data-act="cargo-done">Send it up</button>
      </section>`;
    },
    results() {
      const s = data.summary;
      const camp = c();
      const died = s.outcome === 'died';
      const head = died ? 'Flatlined. Briefly.' : s.outcome === 'missing' ? 'Stumbled home' : s.outcome === 'fled' ? 'Turned back' : s.done ? 'Job done' : 'Home alive';
      const d = s.delta || { cash: 0, prosperity: 0, rep: { meridian: 0, riders: 0 } };
      const deltas = [];
      if (d.cash) deltas.push(`<span class="${d.cash > 0 ? 'good' : 'bad'}">Cash ${signed(d.cash)}</span>`);
      if (d.prosperity) deltas.push(`<span class="good">Deck ${signed(d.prosperity)}</span>`);
      for (const f of ['meridian', 'riders']) if (d.rep?.[f]) deltas.push(`<span class="${d.rep[f] > 0 ? 'good' : 'bad'}">${FACTIONS[f].short} ${signed(d.rep[f])}</span>`);
      return `<section class="result ${died ? 'died' : 'extracted'}">
        <p class="eyebrow">${esc(s.title)}</p>
        <h1 class="result-head">${head}</h1>
        ${died ? `<div class="registry" role="status"><span class="reg-head">${esc(REGISTRY.head)}</span>${REGISTRY.lines.map((l) => `<span>${esc(l)}</span>`).join('')}<span class="reg-foot">${esc(REGISTRY.foot)}</span></div>` : ''}
        ${s.lines.length ? `<table class="ledger">${s.lines.map((l) => `<tr class="${l.tone || ''}"><th>${esc(l.label)}</th><td>${esc(l.value)}</td></tr>`).join('')}</table>` : ''}
        ${deltas.length ? `<div class="deltas">${deltas.join('')}</div>` : ''}
        ${s.lost?.length ? `<p class="lost">Lost: ${esc(s.lost.join(', '))}.</p>` : ''}
        ${s.down ? `<div class="memory"><p><strong>You went down.</strong> Killed by ${esc(s.down.killedBy)}. The clinic's recovery team dragged you back to the deck${s.down.times > 1 ? `, for the ${s.down.times}${['th','st','nd','rd'][s.down.times % 10 > 3 || (s.down.times % 100 > 10 && s.down.times % 100 < 14) ? 0 : s.down.times % 10]} time` : ''}.</p><p class="muted">Gone: everything the trip turned up${s.down.lostKit.length ? `, the kit you wore (${esc(s.down.lostKit.join(', '))})` : ''}${s.down.lostCash ? `, and the ¢${s.down.lostCash} you had on you` : ''}. Kept: what is in the QuikCred kiosk, plug-ins, unlocked guns, the strata you have opened, and every chapter you finished.</p>${s.bounty?.cash ? `<p class="wanted">${esc(s.bounty.name)} has your ¢${s.bounty.cash} as well. Get it back.</p>` : ''}</div>` : ''}
        ${s.obituary ? `<div class="memory"><p><strong>${esc(s.obituary.name)}</strong>, ${esc(TRAITS[s.obituary.trait]?.name.toLowerCase() ?? '')}. ${plural(s.obituary.expeditions, 'run')}, ${plural(s.obituary.kills, 'kill')}. Killed by ${esc(s.obituary.killedBy)}.</p>
          ${s.bounty ? `<p class="wanted"><strong>Wanted: ${esc(s.bounty.name)}.</strong> They took ${s.bounty.gear.length ? esc(s.bounty.gear.map((g) => GEAR[g]?.name.toLowerCase()).join(', ')) : 'what was carried'}. Kill them and bring the effects home.</p>` : ''}
          <p class="muted">Your creds and the deck are still here.</p></div>` : ''}
        ${s.outro ? `<div class="finale"><p class="eyebrow">${s.ending ? 'The end of the story' : 'What happens next'}</p><p class="lede">${esc(s.outro)}</p>
          ${s.ending ? `<p class="lede">${s.ending === 'exposed' ? 'The ledger you leaked did the rest. Meridian is finished below level 40, and Mercy Deck is on a floor plan again, by choice.' : 'The corporation you sold the ledger to will send another director by the next quarter. But tonight every light on the deck is on.'}</p><p class="muted">The deck stays open. There is always more work on the board.</p>` : ''}</div>` : ''}
        ${s.choice ? '<p class="warn">The ledger is in your pack. Talk to the marshal to decide who reads it.</p>' : ''}
        ${s.archive?.line ? `<p class="muted">Run Archive, entry ${s.archive.n}: “${esc(s.archive.line)}”${died && s.archive.st >= 0 ? ` ${esc(ROUTE.strata[s.archive.st].name)} is scouted: the next trip down starts knowing more.` : ''}</p>` : ''}
        <button class="btn" data-act="results-done">${'Back to the deck'}</button>
      </section>`;
    },
  };

  root.addEventListener('animationend', (e) => { if (screen === 'crawl' && e.target.classList.contains('crawl-text')) api.crawlDone(data.next); });
  window.addEventListener('keydown', (e) => { if (screen === 'crawl' && !e.repeat) { e.preventDefault(); api.crawlDone(data.next); } });
  root.addEventListener('click', (e) => {
    if (screen === 'crawl' && !e.target.closest('[data-act]')) { api.crawlDone(data.next); return; }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    api.audio.unlock();
    api.audio.play('ui');
    const act = btn.dataset.act;
    if (act === 'continue') api.continueGame();
    else if (act === 'new') { if (c()) { confirmNew = true; render(); } else api.newCampaign(); }
    else if (act === 'new-yes') api.newCampaign();
    else if (act === 'new-no') { confirmNew = false; render(); }
    else if (act === 'howto') show('howto', { back: screen, backData: data });
    else if (act === 'crawl') show('crawl', { next: 'title' });
    else if (act === 'crawl-done') api.crawlDone(data.next);
    else if (act === 'settings') openPanel('settings', { fromTitle: true });
    else if (act === 'back') show(data.back || 'title', data.backData || {});
    else if (act === 'hire') { const r = R.hireDrifter(c(), Number(btn.dataset.i)); if (r.ok) { api.persist(); api.enterTown('saloon'); } else flash(r.reason); }
    else if (act === 'door') api.pickDoor(Number(btn.dataset.i));
    else if (act === 'goup') api.goUp();
    else if (act === 'loadout') { const r = R.setLoadout(c(), btn.dataset.id); if (r.ok) { api.persist(); render(); } else flash(r.reason); }
    else if (act === 'cargo-toggle') { const i = Number(btn.dataset.i); data.take[i] = !data.take[i]; render(); }
    else if (act === 'cargo-done') { const r = api.cargoDone(data.take); if (!r.ok) flash(r.reason); }
    else if (act === 'results-done') { if (R.needsSuccessor(c())) show('hire'); else api.enterTown(data.summary?.down ? 'clinic' : 'trail'); }
  });

  // ---------------------------------------------------------------- panels
  function openPanel(name, d = {}) {
    panel = name;
    pdata = d;
    notice = '';
    panelEl.hidden = false;
    renderPanel();
    panelEl.querySelector('.sheet')?.focus();
  }
  function closePanel() {
    if (!panel) return;
    const was = panel;
    panel = null;
    panelEl.hidden = true;
    panelEl.innerHTML = '';
    lastPanel = null;
    api.onPanelClose(was);
  }
  // the freight lift's stratum board belongs to the tower; pause, settings and keys follow where Rook is
  function panelMood() {
    if (panel === 'descent') return 'tower';
    if (panel === 'pause' || panel === 'settings' || panel === 'keys') return !pdata.fromTitle && api.inRide() ? 'tower' : 'deck';
    return 'deck';
  }

  const head = (eyebrow, title) => `<div class="bar"><div><p class="eyebrow">${esc(eyebrow)}</p><h2 id="panel-title">${esc(title)}</h2></div><div class="purse num">¢${c()?.cash ?? 0}</div></div>`;
  const foot = (label = 'Step away') => `<div class="row sheet-foot"><button class="btn ghost" data-p="close">${label}</button></div>`;
  const line = (role) => { const t = TALK[role] || DECK_TALK[role] || TALK.townsfolk; return t[Math.min(c().chapter, t.length - 1)]; };
  // the questions a person will take: ASK's, then the ones the deck's growth adds (DECK_ASK)
  const asksFor = (role) => [...(ASK[role] || (DECK_ASK[role] ? [] : ASK.townsfolk)), ...(DECK_ASK[role] || [])];

  function buyRow(title, desc, have, check, label, attrs) {
    return `<div class="item"><div><h3>${esc(title)}</h3><p>${esc(desc)}</p>${have ? `<p class="have">${esc(have)}</p>` : ''}</div>
      <button class="btn ${check.ok ? '' : 'ghost'}" ${attrs} ${check.ok ? '' : 'disabled'}>${esc(label)}<span class="btn-sub">${check.ok ? `¢${check.price}` : check.price !== undefined ? `¢${check.price} · ${esc(check.reason)}` : esc(check.reason)}</span></button></div>`;
  }

  function missionCard(m, compact = false) {
    const tags = [];
    if (m.kind === 'story') tags.push(`Chapter ${m.chapter}`);
    if (m.faction) tags.push(FACTIONS[m.faction].short);
    if (m.kind === 'descent') tags.push('Roguelike run', `${m.floors} floors`, m.best ? `Best: floor ${m.best}` : 'Never finished');
    else tags.push(m.gen === 'mine' ? 'Underground' : m.night ? 'In lockdown' : 'District');
    if (m.kind === 'job' && m.tier) tags.push(`Danger ${m.tier}`);
    if (m.line) tags.push(`${m.line} line · hard`);
    const rep = Object.entries(m.rep).map(([f, d]) => `${FACTIONS[f].short} ${signed(d)}`);
    return `<article class="bill ${m.faction || 'none'} ${m.kind === 'story' ? 'is-selected' : ''}">
      <div class="tags">${tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div>
      <h3>${esc(m.title)}</h3>
      <p class="brief">${esc(m.brief)}</p>
      <p class="reward num">${m.kind === 'descent' ? 'Paid by the floor, even if you do not come back' : m.cash ? `¢${m.cash}` : 'Paid on proof'}${rep.length ? ' · ' + esc(rep.join(' · ')) : ''}${m.prosperity ? ` · Mercy ${signed(m.prosperity)}` : ''}</p>
      ${compact ? '' : `<button class="btn" data-p="pick" data-id="${esc(m.id)}">Take this job</button>`}
    </article>`;
  }

  function loadout() {
    const camp = c(), ch = camp.character;
    const guns = ['revolver', ...camp.armory.guns].map((g) => GUNS[g].name);
    const warn = [];
    if (ch.hp < R.maxHp(ch) * 0.6) warn.push('You are hurt. The doctor is across the street.');
    if (ch.cartridges < 30) warn.push('You are low on cartridges. The general store sells them.');
    if (ch.bandages === 0) warn.push('You carry no dressings.');
    return `<dl class="kit">
      <div><dt>Health</dt><dd><span class="hp"><span style="width:${(ch.hp / R.maxHp(ch)) * 100}%"></span></span><span class="num">${ch.hp}/${R.maxHp(ch)}</span></dd></div>
      <div><dt>Guns</dt><dd>${esc(guns.join(', '))}</dd></div>
      <div><dt>Carried</dt><dd class="num">${ch.cartridges} slugs${camp.armory.guns.includes('shotgun') ? `, ${ch.shells} shells` : ''}, ${plural(ch.bandages, 'dressing')}, ${ch.dynamite} dynamite, ${plural(ch.spikes || 0, 'jack spike')}</dd></div>
      <div><dt>Plug-ins</dt><dd>${R.fittedPlugins(ch).length ? esc(R.fittedPlugins(ch).map((t) => TRAITS[t].name).join(', ')) : 'None fitted'}${R.trayPlugins(camp).length ? ` · ${R.trayPlugins(camp).length} on Doc's tray` : ''}</dd></div>
      <div><dt>Kit</dt><dd>${ch.gear.length ? esc(ch.gear.map((g) => GEAR[g].name).join(', ')) : 'None'}</dd></div>
    </dl>${warn.map((w) => `<p class="warn">${esc(w)}</p>`).join('')}`;
  }

  /** WARDEN's file on Rook: what it has learned across runs, and (at the customs hall) a way to wipe it. */
  function wardenFile(camp, offer) {
    const W = camp.warden;
    if (!W || (!W.level && !W.focus)) return offer ? '<p class="muted">WARDEN has nothing on file for you. Keep it that way, or come back when it does.</p>' : '';
    const P = WARDEN.patterns[W.focus];
    const bars = '▮'.repeat(W.level) + '▯'.repeat(WARDEN.max - W.level);
    const ok = R.canScrubWarden(camp);
    return `<div class="warden-file"><h3 class="section">WARDEN's file on you</h3>
      <p><span class="threat">${bars}</span> ${P ? `Pattern logged: <strong>${esc(P.line.toLowerCase())}</strong>. It sends <strong>${esc(P.reply)}</strong> (${esc(ELITES[P.counter]?.name ?? '')} elites) and starts every run ${W.level ? `already ${W.level} step${W.level === 1 ? '' : 's'} into its counter` : 'with the file open'}.` : 'It is watching.'}</p>
      <p class="muted">It forgets a little each run. Fight differently and it rewrites the file.</p>
      ${offer ? `<div class="row"><button class="btn" data-p="scrub" ${ok.ok ? '' : 'disabled'}>Have Winslow scrub the file<span class="btn-sub">¢${WARDEN.scrub}${ok.ok ? '' : ' · ' + esc(ok.reason)}</span></button></div>` : ''}
    </div>`;
  }

  /** The plug-in rack: sockets (fitted, with a pull button) and Doc's tray (owned, with a fit button). */
  function plugRack(camp, who) {
    const ch = camp.character, fitted = R.fittedPlugins(ch), slots = R.pluginSlots(camp), tray = R.trayPlugins(camp);
    const row = (id, btn) => `<div class="item built"><div><h3>${esc(TRAITS[id].name)}</h3><p>${esc(TRAITS[id].desc)}</p><p class="bad">Drawback: ${esc(TRAITS[id].drawback)}</p></div>${btn}</div>`;
    const pull = (id) => { const ok = R.canPullPlugin(camp, id); return `<button class="btn ghost" data-p="plugpull" data-id="${id}" ${ok.ok ? '' : 'disabled'}>Pull it<span class="btn-sub">¢${PLUGINS.pull}${ok.ok ? '' : ' · ' + esc(ok.reason)}</span></button>`; };
    const fit = (id) => { const ok = R.canFitPlugin(camp, id); return `<button class="btn" data-p="plugfit" data-id="${id}" ${ok.ok ? '' : 'disabled'}>Fit it<span class="btn-sub">¢${PLUGINS.fit}${ok.ok ? '' : ' · ' + esc(ok.reason)}</span></button>`; };
    const empty = Array.from({ length: Math.max(0, slots - fitted.length) }, () => '<div class="item locked"><div><h3>Empty socket</h3><p>Nothing in it. Doc can fit something from the tray.</p></div></div>').join('');
    const more = slots < 1 + PLUGINS.slots.extra.length ? `<p class="muted">Sockets: ${slots}. ${esc(INVESTMENTS.splice?.name ?? 'A splice bench')} (customs hall) would give you another.</p>` : `<p class="muted">Sockets: ${slots}.</p>`;
    return `<h3 class="section">Fitted</h3>${more}<div class="items">${fitted.map((id) => row(id, pull(id))).join('')}${empty}</div>
      <h3 class="section">${who === 'Doc' ? 'On the tray' : 'On Doc\'s tray'}</h3>
      ${tray.length ? `<div class="items">${tray.map((id) => row(id, who === 'Doc' ? fit(id) : '<span class="have">Doc fits these</span>')).join('')}</div>` : '<p class="muted">Nothing waiting. Plug-ins come off dead machines, now and then out of a cache. Get one home and it lands here.</p>'}`;
  }

  const PANELS = {
    store() {
      const camp = c(), ch = camp.character;
      return `${head(SHOPS.store.keeper, 'General Store')}
        <p class="muted">“${esc(line('townsfolk'))}”</p>
        <div class="items">${Object.entries(SUPPLIES).map(([id, s]) => buyRow(s.name, s.desc, `Carrying ${ch[s.field]} of ${R.ammoCap(camp, s.field)}`, R.canBuy(camp, id), 'Buy', `data-p="buy" data-id="${id}"`)).join('')}</div>${foot()}`;
    },
    gunsmith() {
      const camp = c();
      const ups = camp.armory.upgrades;
      const stat = (g) => {
        const s = gunStats(g, ups);
        const bits = [`${s.pellets ? `${s.pellets} × ${s.damage}` : s.damage} damage`, `${(1 / s.cooldown).toFixed(1)} shots a second`, `${s.mag} ${s.ammo ? 'rounds' : 'charges'}`, `${Math.round(s.range / 32)} m`];
        bits.push(s.recharge ? 'recharges, no ammunition' : s.magReload ? `swaps the magazine in ${s.magReload} s` : `loads one round every ${s.reloadRound} s`);
        if (s.ammo) bits.push(`uses ${s.ammo}`);
        if (s.pierce) bits.push(`pierces ${s.pierce + 1} targets`);
        if (s.chain) bits.push(`jumps to ${s.chain} more`);
        if (s.robotMul > 1) bits.push(`+${Math.round((s.robotMul - 1) * 100)}% to machines`);
        return bits.join(' · ');
      };
      const lo = R.loadoutOf(camp);
      const carryBtn = (g, sub) => (g === lo ? `<span class="have">Your loadout<br><span class="muted">${sub}</span></span>` : `<button class="btn ghost" data-p="loadout" data-id="${g}">Take it down<span class="btn-sub">${sub}</span></button>`);
      const guns = GUN_ORDER.map((g) => {
        const owned = g === 'revolver' || camp.armory.guns.includes(g);
        const def = GUNS[g];
        return owned
          ? `<div class="item built"><div><h3>${esc(def.name)} <span class="muted">· ${esc(def.role)}</span></h3><p>${esc(def.desc)}</p><p class="have">${esc(stat(g))}</p></div>${g === 'revolver' ? '<span class="have">You always carry it</span>' : carryBtn(g, 'Unlocked: in caches')}</div>`
          : def.base
            ? `<div class="item built"><div><h3>${esc(def.name)} <span class="muted">· ${esc(def.role)}</span></h3><p>${esc(def.desc)}</p><p class="have">${esc(stat(g))}</p></div>${carryBtn(g, 'Stock: in caches')}</div>`
            : buyRow(`${def.name} · ${def.role}`, def.desc, stat(g), R.canBuyGun(camp, g), 'Unlock', `data-p="gun" data-id="${g}"`);
      }).join('');
      const work = Object.entries(UPGRADES).filter(([, u]) => !u.blueprint).map(([id, u]) => (ups.includes(id)
        ? `<div class="item built"><div><h3>${esc(u.name)}</h3><p>${esc(u.desc)}</p></div><span class="have">Fitted</span></div>`
        : buyRow(u.name, u.desc, GUNS[u.gun].name, R.canBuyUpgrade(camp, id), 'Fit', `data-p="upgrade" data-id="${id}"`))).join('');
      return `${head(SHOPS.gunsmith.keeper, 'Gun counter')}
        <p class="lede">“You go down with the sidearm and one gun of your choice: that is your loadout. Every floor has a weapons cache on the way to the job, amber beam, marked on your HUD, with a gun in it. Gunhands and troopers drop theirs now and then. Pay me to build a gun and it can turn up in the caches, and you can take it down.”</p>
        <p class="muted">What you find stays with you floor to floor until the trip ends. Try any gun at the range behind the counter.</p>
        <p class="muted">“And do not bring me plug-ins. I build guns. A gun does not decide it would rather be a forklift halfway through a fight. Take them to Doc.”</p>
        ${loadoutBlock(camp, 'data-p')}
        <h3 class="section">Guns</h3><div class="items">${guns}</div>
        <h3 class="section">Workshop</h3><div class="items">${work}</div>${foot()}`;
    },
    outfitter() {
      const camp = c(), ch = camp.character;
      const stock = Object.entries(TRAITS).filter(([, t]) => t.shop).map(([id, t]) => ((camp.plugins || []).includes(id)
        ? `<div class="item built"><div><h3>${esc(t.name)}</h3><p>${esc(t.desc)}</p><p class="muted">Drawback: ${esc(t.drawback)}</p></div><span class="have">Owned</span></div>`
        : buyRow(t.name, `${t.desc} Drawback: ${t.drawback}`, '', R.canBuyPlugin(camp, id), 'Buy', `data-p="plugbuy" data-id="${id}"`))).join('');
      return `${head(SHOPS.outfitter.keeper, 'Rig shop')}
        <h3 class="section">Plug-ins</h3>
        <p class="muted">“I sell two kinds of plug-in: cheap, and the ones I have. They are the same two. The good stuff comes off dead machines, and Doc fits it, because I do not do necks. I will pull one out for you, though. That I enjoy.”</p>
        <div class="items">${stock}</div>
        ${plugRack(camp, 'Opal')}
        <h3 class="section">Kit</h3>
        <p class="muted">Kit is worn. If you go down, whoever put you there wears it next.</p>
        <div class="items">${Object.entries(GEAR).map(([id, g]) => (ch.gear.includes(id)
    ? `<div class="item built"><div><h3>${esc(g.name)}</h3><p>${esc(g.desc)}</p></div><span class="have">Worn</span></div>`
    : buyRow(g.name, g.desc, '', R.canBuy(camp, id), 'Buy', `data-p="buy" data-id="${id}"`))).join('')}</div>${foot()}`;
    },
    // the QuikCred kiosk: put creds where going down cannot reach them, for a fee and a wait
    atm() {
      const camp = c(), v = R.vaultInfo(camp), fee = (n) => R.depositFee(n);
      const opt = (n, label) => `<button class="btn ${camp.cash > n ? '' : 'ghost'}" data-p="deposit" data-id="${n}" ${camp.cash > ATM.minFee && camp.cash >= Math.min(n, camp.cash) ? '' : 'disabled'}>${label}<span class="btn-sub">fee ¢${fee(Math.min(n, camp.cash))}</span></button>`;
      return `${head('QuikCred', 'Deposits for the unregistered')}
        <p class="muted">“YOUR FUNDS ARE SAFE WITH QUIKCRED.” The screen is cracked and the logo is three owners old. It takes ${Math.round(ATM.fee * 100)}% and holds every deposit for ${ATM.lock} trips while it “verifies” you. What is in here does not go down with you. What is in your pocket does.</p>
        <dl class="kit"><div><dt>On you</dt><dd class="num">¢${camp.cash}</dd></div><div><dt>Ready to take out</dt><dd class="num">¢${v.ready}</dd></div>
          ${v.locked.map((d) => `<div><dt>Locked</dt><dd class="num">¢${d.amount} · ${d.trips} trip${d.trips === 1 ? '' : 's'}</dd></div>`).join('')}</dl>
        <div class="row">${opt(50, 'Deposit ¢50')}${opt(150, 'Deposit ¢150')}<button class="btn" data-p="deposit" data-id="all" ${camp.cash > ATM.minFee ? '' : 'disabled'}>Deposit everything<span class="btn-sub">¢${camp.cash}</span></button></div>
        <div class="row"><button class="btn ghost" data-p="withdraw" ${v.ready ? '' : 'disabled'}>Take out ¢${v.ready}</button></div>
        ${foot()}`;
    },
    clinic() {
      const camp = c(), ch = camp.character;
      const max = R.maxHp(ch), price = R.clinicPrice(camp);
      const hurt = ch.hp < max;
      return `${head(SHOPS.clinic.keeper, 'Clinic')}
        <p class="muted">${hurt ? '“Sit. Hold still. This is going to sting.”' : '“Nothing wrong with you that a week of sleep would not fix.”'}</p>
        <dl class="kit"><div><dt>Health</dt><dd><span class="hp"><span style="width:${(ch.hp / max) * 100}%"></span></span><span class="num">${ch.hp}/${max}</span></dd></div></dl>
        <div class="row"><button class="btn" data-p="treat" ${hurt && camp.cash >= price ? '' : 'disabled'}>Get patched up<span class="btn-sub">${!hurt ? 'In good health' : price ? `¢${price}` : 'Free: the clinic is stocked'}</span></button></div>
        <h3 class="section">Plug-ins</h3>
        <p class="muted">“Bring me what you pull off the machines and I will wire it in, in the back room, for ¢${PLUGINS.fit}. Do not ask where the last owner is. It was a forklift.”</p>
        ${plugRack(camp, 'Doc')}
        ${foot()}`;
    },
    hall() {
      const camp = c();
      const meter = (f) => `<div class="stat"><span class="k">${esc(FACTIONS[f].name)}</span><span class="v num ${camp.rep[f] > 0 ? 'good' : camp.rep[f] < 0 ? 'bad' : ''}">${signed(camp.rep[f])}</span>
        <div class="meter"><span class="mid"></span><span class="pin" style="left:${((camp.rep[f] + 5) / 10) * 100}%"></span></div></div>`;
      const perks = R.perkDetails(camp);
      return `${head('The Unlisted', 'Customs Hall')}
        <div class="status three"><div class="stat"><span class="k">The deck</span><span class="v">${esc(R.prosperityLabel(camp.prosperity))}</span><span class="have">Standing ${camp.prosperity}</span></div>${meter('meridian')}${meter('riders')}</div>
        ${perks.length ? `<div class="perks">${perks.map((p) => `<p class="${p.bad ? 'bad' : 'good'}"><strong>${esc(p.name)}.</strong> ${esc(p.desc)}</p>`).join('')}</div>` : ''}
        ${wardenFile(camp, true)}
        <p class="muted">Intel given to the Unlisted: <strong>${camp.intel || 0}</strong>. ${R.sectionOpen(camp, 'network') ? 'The Resistance Network has a desk at the back of the hall.' : `At ${Math.min(...Object.values(NETWORK).map((n) => n.intel))} the Resistance Network starts helping on your trips down. Hattie's trading post takes contraband; the Unlisted would rather have it for free.`}</p>
        <h3 class="section">Put creds into the deck</h3>
        <div class="items">${Object.entries(INVESTMENTS).map(([id, inv]) => (camp.investments.includes(id)
    ? `<div class="item built"><div><h3>${esc(inv.name)}</h3><p>${esc(inv.effect)}</p></div><span class="have">Done</span></div>`
    : buyRow(inv.name, inv.effect, '', R.canInvest(camp, id), 'Fund', `data-p="invest" data-id="${id}"`))).join('')}</div>${foot()}`;
    },
    // the Trading Post at General Supply: the stash, and what to do with each piece of it
    trade() {
      const camp = c(), rows = R.stashCounts(camp);
      const act = (id, use, label, sub) => {
        const ok = R.canUseContraband(camp, id, use);
        if (!CONTRABAND[id].uses.includes(use)) return '';
        return `<button class="btn ${ok.ok ? (use === 'sell' ? 'ghost' : '') : 'ghost'}" data-p="contra" data-id="${id}" data-use="${use}" ${ok.ok ? '' : 'disabled'}>${label}<span class="btn-sub">${esc(ok.ok ? sub : ok.reason)}</span></button>`;
      };
      const list = rows.map((r) => {
        const next = R.researchOutcome(camp, r.id);
        return `<div class="item contra"><div><h3>${esc(r.name)} <span class="n">×${r.n}</span></h3><p>${esc(r.desc)}</p>
          <p class="have">Bulk ${'▮'.repeat(r.bulk)}${r.uses.includes('research') ? ` · research: ${next ? `${esc(next.title)} (${esc(next.reward)})` : 'nothing new in it'}` : ''}</p></div>
          <div class="acts">${act(r.id, 'sell', 'Sell', `¢${r.sell}`)}${act(r.id, 'give', 'Give to the Unlisted', `intel +${r.intel || 0}, Unlisted +1`)}${act(r.id, 'research', r.id === 'blueprint' ? 'Give it to Tess' : 'Have Eli study it', 'research')}</div></div>`;
      }).join('');
      return `${head(SHOPS.trade.keeper, 'Trading Post')}
        <p class="muted">“I do not want to know where it came from. I want to know what it weighs.” Contraband is not sold at the lift: it comes here. Sell it for creds, hand it to the Unlisted, or have it taken apart for what it knows.</p>
        <dl class="kit"><div><dt>Intel given</dt><dd class="num">${camp.intel || 0}</dd></div><div><dt>Unlisted</dt><dd class="num">${signed(camp.rep.riders)}</dd></div><div><dt>In the stash</dt><dd class="num">${(camp.stash || []).length}</dd></div></dl>
        <div class="items">${list || '<p class="muted">The stash is empty. Contraband turns up in caches down the shaft, more often in the good ones and on elite floors.</p>'}</div>${foot()}`;
    },
    // the Workshop at the gun counter: mods built from researched blueprints
    workshop() {
      const camp = c(), ups = camp.armory.upgrades;
      const mods = Object.entries(UPGRADES).filter(([, u]) => u.blueprint).map(([id, u]) => (ups.includes(id)
        ? `<div class="item built"><div><h3>${esc(u.name)}</h3><p>${esc(u.desc)}</p><p class="have">${esc(GUNS[u.gun].name)}</p></div><span class="have">Fitted</span></div>`
        : (camp.mods || []).includes(id) ? buyRow(u.name, u.desc, GUNS[u.gun].name, R.canBuyUpgrade(camp, id), 'Build', `data-p="upgrade" data-id="${id}"`)
          : `<div class="item locked"><div><h3>Blueprint missing</h3><p>Research more Manufacturing Blueprints or contraband to find out what Tess could build here.</p></div></div>`)).join('');
      return `${head(SHOPS.workshop.keeper, 'Workshop')}
        <p class="muted">“Numbers are for accountants. These change what the gun does.” Mods are built from blueprints you bring home and have researched, and stay fitted for good.</p>
        <div class="items">${mods}</div>${foot()}`;
    },
    // the Archive at the feed terminal: investigations, opened by researching contraband
    archive() {
      const camp = c(), open = camp.investigations || [];
      const entries = Object.entries(INVESTIGATIONS).map(([id, I]) => (open.includes(id)
        ? `<div class="archive-entry"><p class="eyebrow">${esc(CONTRABAND[I.needs].name)}</p><h3>${esc(I.title)}</h3><p>${esc(I.text)}</p><p class="have">${esc(I.reward)}</p></div>`
        : `<div class="item locked"><div><h3>Sealed entry</h3><p class="have">Research: ${esc(CONTRABAND[I.needs].name)}</p></div></div>`)).join('');
      return `${head(SHOPS.archive.keeper, 'Archive')}
        <p class="muted">“Everything WARDEN deleted, I keep. It is not hoarding if it is alphabetised.” ${open.length} of ${Object.keys(INVESTIGATIONS).length} entries open. Contraband researched at the Trading Post opens the rest.</p>
        <div class="items">${entries}</div>${foot()}`;
    },
    // the Resistance Network at the customs hall: what intel buys on the way down
    network() {
      const camp = c(), have = R.networkAssists(camp);
      const rows = Object.entries(NETWORK).map(([id, n]) => `<div class="item ${have.includes(id) ? 'built' : 'locked'}"><div><h3>${esc(n.name)}</h3><p>${esc(n.desc)}</p></div><span class="have">${have.includes(id) ? 'On every trip' : `At ${n.intel} intel`}</span></div>`).join('');
      return `${head('The Unlisted', 'Resistance Network')}
        <p class="muted">“Give us what you find and we will make the shaft a little shorter.” Intel given: <strong>${camp.intel || 0}</strong>. It comes from contraband given to the Unlisted at the Trading Post, and from some of what the Archive turns up.</p>
        <div class="items">${rows}</div>
        ${(camp.revealed || []).length ? `<p class="good">Mapped for good: ${esc(camp.revealed.map((st) => ROUTE.strata[st].name).join(', '))}.</p>` : ''}
        ${(camp.boons || []).length ? `<p class="good">Waiting for your next trip: ${esc(camp.boons.map((r) => RELICS[r].name).join(', '))}.</p>` : ''}${foot()}`;
    },
    // the Wall, as the Run Archive: every trip, newest first
    runs() {
      const camp = c(), runs = [...(camp.runs || [])].reverse();
      const label = { extracted: 'Came back up', fled: 'Turned back', died: 'Went down', missing: 'Stumbled home' };
      const list = runs.map((r) => `<div class="run ${esc(r.outcome)}"><span class="no">${r.n}</span>
        <span class="line">${esc(r.line)}</span>
        <span class="meta">${esc([r.where, label[r.outcome], `${plural(r.cleared, 'floor')} cleared`, r.boss ? 'boss down' : '', r.chapters.length ? `chapter: ${r.chapters.join(', ')}` : '',
          r.systems.length ? `systems: ${r.systems.map((k) => SYSTEMS[k]?.label.toLowerCase()).join(', ')}` : '', r.contraband.length ? `brought home: ${r.contraband.join(', ')}` : '',
          r.events?.length ? `events: ${r.events.map((k) => RUN_EVENTS[k]?.name.toLowerCase()).filter(Boolean).join(', ')}` : '',
          r.shortcuts?.length ? `opened: ${r.shortcuts.map((k) => SHORTCUTS[k]?.name).filter(Boolean).join(', ')}` : '',
          r.killedBy ? `by ${r.killedBy}` : ''].filter(Boolean).join(' · '))}</span></div>`).join('');
      return `${head('The Wall', 'Run Archive')}
        ${pdata.text ? `<p class="muted">${esc(pdata.text)}</p>` : ''}
        <p class="muted">The engraver keeps a plate for every trip down, whether or not you came back on your feet. The last ${RUNS_SHOWN} are here.</p>
        <div class="runs">${list || '<p class="muted">No trips yet. The plate is blank and very clean.</p>'}</div>${foot()}`;
    },
    telegraph() {
      const wires = R.telegrams(c(), 24);
      return `${head(SHOPS.telegraph.keeper, 'Feed terminal')}
        <div class="tape-feed">${wires.map((t) => `<p class="tape"><span class="stamp">Deck 12 · run ${t.at}</span>${esc(t.text)}</p>`).join('') || '<p class="muted">The feed is quiet.</p>'}</div>${foot()}`;
    },
    saloon() {
      return `${head(SHOPS.saloon.keeper, 'The Low Tide')}
        <p class="lede">“${esc(line('barkeep'))}”</p>
        <div class="row"><button class="btn" data-p="jobs">See the job board</button></div>${foot()}`;
    },
    stable() { return PANELS.jobs(); },
    // the freight lift: which stratum to go down into
    descent() {
      const camp = c(), open = R.strataOpen(camp);
      const ch = R.currentChapter(camp), chSt = ch ? R.stratumOf(ch.id) : -1;
      return `${head('Freight lift', 'Going down')}
        <p class="muted">One trip is one stratum: pick a door at every lift stop, beat the boss at the bottom, ride back up with what you carry. Going down on the way loses the trip, your kit and the creds on you.</p>
        <div class="strata">${ROUTE.strata.map((S, i) => {
          const locked = i > open, cleared = i < (camp.depth || 0);
          return `<article class="stratum ${locked ? 'locked' : ''}">
            <p class="eyebrow">${esc(S.depth)}${cleared ? ' · cleared' : ''}</p><h3>${esc(S.name)}</h3><p>${esc(S.blurb)}</p>
            ${i === chSt && !camp.pendingChoice ? `<p class="good">Next chapter is down here: <strong>${esc(ch.title)}</strong>.</p>` : ''}
            <button class="btn ${locked ? 'ghost' : ''}" data-p="route" data-id="${i}" ${locked ? 'disabled' : ''}>${locked ? 'Shut: beat the stratum above' : 'Go down'}<span class="btn-sub">${S.picks + 1} floors</span></button>
          </article>`;
        }).join('')}</div>
        ${camp.pendingChoice ? '<p class="warn">The marshal is waiting on your decision about the ledger. The story waits until you make it.</p>' : ''}
        ${loadout()}${foot()}`;
    },
    jobs() {
      const camp = c();
      const list = R.availableMissions(camp);
      if (pdata.pick) {
        const m = list.find((x) => x.id === pdata.pick);
        if (m) {
          return `${head('Before you go', m.title)}
            ${missionCard(m, true)}
            ${m.hint ? `<p class="muted">${esc(m.hint)}</p>` : ''}
            ${loadout()}
            <div class="row"><button class="btn" data-p="ride" data-id="${esc(m.id)}">Go<span class="btn-sub">Take the lift now</span></button><button class="btn ghost" data-p="unpick">Not yet</button></div>`;
        }
      }
      return `${head('Mercy Deck', 'Work')}
        ${camp.pendingChoice ? '<p class="warn">The marshal is waiting on your decision about the ledger. The story does not move until you make it.</p>' : ''}
        ${R.storyDone(camp) ? '<p class="muted">The story is finished. These jobs get harder, and pay better, the longer you keep running them.</p>' : ''}
        <div class="bills">${list.map((m) => missionCard(m)).join('') || '<p class="muted">Nothing on the board today.</p>'}</div>${foot()}`;
    },
    talk() {
      const camp = c();
      const role = pdata.role;
      const chapter = R.currentChapter(camp);
      const giver = chapter && !camp.pendingChoice && chapter.giver === role;
      let body = `<p class="lede">“${esc(line(role))}”</p>`;
      if (role === 'marshal' && camp.pendingChoice === 'ledger') {
        body = `<div class="decision"><h3>Who reads the Site 9 ledger?</h3>
          <p>Unit numbers, dates, the intake list, and what is under the foundations. It is the only copy.</p>
          <div class="choices">
            <div class="choice"><h4>Give it to the Unlisted</h4><p>They will put it on every screen they can reach. Unlisted +3, Meridian −3, Deck +1. The machines will be sent after you.</p><button class="btn" data-p="ledger" data-id="expose">Expose Meridian</button></div>
            <div class="choice"><h4>Sell it back</h4><p>300 creds and the corporation's gratitude. Meridian +2, Unlisted −2. Nobody ever reads it.</p><button class="btn ghost" data-p="ledger" data-id="sell">Take the money</button></div>
          </div></div>`;
      } else if (giver) {
        const m = R.availableMissions(camp).find((x) => x.kind === 'story');
        const st = m ? R.stratumOf(m.key) : -1;
        body += m ? `${missionCard(m, true)}<p class="lede">It is down in <strong>${esc(ROUTE.strata[st]?.name ?? 'the tower')}</strong>. Take the freight lift at the west end of the concourse, go down into that stratum, and pick it at a lift stop.</p>${st > R.strataOpen(camp) ? `<p class="warn">The lift does not go that deep yet: beat the boss of ${esc(ROUTE.strata[R.strataOpen(camp)].name)} first.</p>` : ''}` : '';
      } else if (role === 'undertaker') {
        body += camp.fallen.length
          ? `<div class="graves">${camp.fallen.slice(-6).reverse().map((f) => `<div class="grave"><h3>${esc(f.name)}</h3><p class="epitaph">Killed by ${esc(f.killedBy)}.</p><p class="have">${plural(f.expeditions, 'run')} · ${plural(f.kills ?? 0, 'kill')}</p></div>`).join('')}</div>`
          : '<p class="muted">Nobody of yours is up there yet.</p>';
        body += '<div class="row"><button class="btn ghost" data-p="open" data-id="runs">Read the Run Archive</button></div>';
      }
      // questions: what this person will talk about at this point in the story
      const done = camp.chapter;
      const qs = asksFor(role).map((t, i) => ({ ...t, i })).filter((t) => done >= (t.from ?? 0) && done <= (t.until ?? 99)
        && (!t.seen || (camp.found || {})[t.seen] > 0) && (!t.section || R.sectionOpen(camp, t.section)) && (!t.area || R.deckAreaOpen(camp, t.area)));
      if (pdata.ask !== undefined) {
        const t = asksFor(role)[pdata.ask];
        const ans = Array.isArray(t.a) ? t.a[Math.min(Math.max(0, done - (t.from ?? 0)), t.a.length - 1)] : t.a;
        body += `<div class="answer"><p class="muted">You: ${esc(t.q)}</p><p class="lede">“${esc(ans)}”</p></div>`;
      }
      if (qs.length) body += `<div class="asks">${qs.map((t) => `<button class="btn ghost small${(pdata.asked || []).includes(t.i) ? ' asked' : ''}" data-p="ask" data-id="${t.i}">${esc(t.q)}</button>`).join('')}</div>`;
      return `${head('Mercy Deck', pdata.name || 'Someone on the deck')}${body}${foot('Walk on')}`;
    },
    journal() {
      const camp = c();
      const done = CHAPTERS.slice(0, camp.chapter);
      const now = R.currentChapter(camp);
      const who = (g) => (g === 'rider' ? 'Nell Dunmore, the courier outside the Low Tide' : 'Marshal Silas Quill, outside the customs hall');
      const next = camp.pendingChoice
        ? '<div class="decision"><h3>Now: decide who reads the ledger</h3><p>Talk to the marshal outside the customs hall.</p></div>'
        : now
          ? `<div class="decision"><h3>Now: chapter ${camp.chapter + 1} of ${CHAPTERS.length}, ${esc(now.title)}</h3><p><strong>${esc(now.goal)}</strong></p><p>${esc(now.brief)}</p><p class="muted">To start it, talk to ${esc(who(now.giver))} (the gold marker in town), or take the freight lift at the west end of the concourse.</p></div>`
          : '<div class="decision"><h3>The story is finished</h3><p>Mercy Deck stands. There is always more work on the board at the Low Tide.</p></div>';
      const past = done.length
        ? `<h3 class="section">The story so far</h3><ol class="journal">${done.map((ch) => `<li><strong>${esc(ch.title)}.</strong> ${esc(ch.recap)}</li>`).join('')}</ol>`
        : `<h3 class="section">How it began</h3><ol class="journal">${PROLOGUE.map((p) => `<li><strong>${esc(p.title)}.</strong> ${esc(p.text)}</li>`).join('')}</ol>`;
      const ahead = now ? `<p class="muted">Still ahead: ${CHAPTERS.slice(camp.chapter + 1).map((ch) => esc(ch.title)).join(' · ') || 'nothing after this one'}.</p>` : '';
      const logs = (camp.logs || []).length
        ? `<h3 class="section">Intake records (${camp.logs.length} of ${LOGS.length})</h3><ol class="journal">${camp.logs.map((n) => LOGS[n]).filter(Boolean).map((l) => `<li><strong>${esc(l.title)}.</strong> ${esc(l.text)}</li>`).join('')}</ol>`
        : `<p class="muted">Intake records turn up once a run, on a terminal somewhere on the map. Carry one home and it goes here.</p>`;
      const inv = (camp.investigations || []).filter((k) => INVESTIGATIONS[k]);
      const found = inv.length ? `<h3 class="section">Investigations (${inv.length} of ${Object.keys(INVESTIGATIONS).length})</h3><ol class="journal">${inv.map((k) => `<li><strong>${esc(INVESTIGATIONS[k].title)}.</strong> ${esc(INVESTIGATIONS[k].text)}</li>`).join('')}</ol>` : '';
      // the rig: what is fitted, what is waiting, how many spikes; in the deck's dry voice
      const ch = camp.character, fit = ch ? R.fittedPlugins(ch) : [], tray = R.trayPlugins(camp);
      const rig = ch ? `<h3 class="section">Your rig</h3><p>${fit.length ? `Fitted: ${fit.map((t) => `<strong>${esc(TRAITS[t].name)}</strong> (${esc(TRAITS[t].drawback.toLowerCase())})`).join('; ')}.` : 'Nothing fitted. Your socket is empty, which Doc says is the healthiest thing about you.'}
        ${tray.length ? ` On Doc's tray: ${esc(tray.map((t) => TRAITS[t].name).join(', '))}.` : ''} Sockets: ${R.pluginSlots(camp)}. Jack spikes: ${ch.spikes || 0} of ${R.ammoCap(camp, 'spikes')}.</p>
        <p class="muted">Plug-ins come off dead machines and out of caches. They only count once they are up on the deck; Doc fits them at the clinic. Spikes are one use each: Hattie sells them.</p>` : '';
      return `<div class="bar"><div><p class="eyebrow">Journal</p><h2 id="panel-title">What is going on</h2></div></div>${next}${rig}${wardenFile(camp, false)}${past}${logs}${found}${shortcutJournal(camp)}${ahead}${foot('Close')}`;
    },
    pause() {
      const ride = api.inRide();
      const s = api.settings();
      return `<div class="bar"><div><p class="eyebrow">Paused${c()?.character ? ' · ' + esc(c().character.name) : ''}</p><h2 id="panel-title">${ride ? esc(api.rideTitle()) : 'Mercy Deck'}</h2></div></div>
        ${ride ? `<ul class="objectives">${api.objectives().map((o) => `<li class="${o.done ? 'done' : ''}">${esc(o.text)}</li>`).join('')}</ul>` : ''}
        <div class="row">
          <button class="btn" data-p="close">Resume</button>
          <button class="btn ghost" data-p="open" data-id="journal">Journal</button>
          <button class="btn ghost" data-p="open" data-id="settings">Settings</button>
          <button class="btn ghost" data-p="open" data-id="keys">Controls</button>
          <button class="btn ghost" data-p="mute">${s.mute ? 'Sound is off' : 'Sound is on'}</button>
        </div>
        ${pdata.giveup ? `<div class="confirm"><p><strong>Give up this run?</strong> You walk home alive, with your supplies, and nothing you picked up.</p>
          <div class="row"><button class="btn danger" data-p="giveup-yes">Turn back</button><button class="btn ghost" data-p="giveup-no">Keep going</button></div></div>`
    : `<div class="row">${ride ? '<button class="link" data-p="giveup">Give up and walk home</button>' : '<button class="link" data-p="quit">Save and go to the title screen</button>'}</div>`}`;
    },
    keys() {
      return `<div class="bar"><div><p class="eyebrow">Controls</p><h2 id="panel-title">Keys</h2></div></div>
        <table class="keys">
          <tr><th>Move</th><td>W A S D</td></tr><tr><th>Look</th><td>Mouse. Click once to take the mouse; Esc lets go. Arrow keys also turn.</td></tr>
          <tr><th>Sprint</th><td>Shift</td></tr><tr><th>Dodge roll</th><td>Space</td></tr>
          <tr><th>Fire</th><td>Left click; hold to keep firing</td></tr><tr><th>Alt fire</th><td>Right click or F: fan the sidearm, both barrels, or an overcharged bolt</td></tr>
          <tr><th>Guns</th><td>1 to 7, mouse wheel, or X</td></tr><tr><th>Reload</th><td>R</td></tr>
          <tr><th>Charge</th><td>G</td></tr><tr><th>Dressing</th><td>Q</td></tr>
          <tr><th>Use / talk</th><td>E (hold for caches and objectives)</td></tr><tr><th>Map</th><td>M or Tab</td></tr>
          <tr><th>Journal</th><td>J</td></tr><tr><th>Controller</th><td>Left stick moves, right stick looks. Buttons are listed, and can be changed, in Settings.</td></tr>
        </table>
        <p class="muted keys-line">On a phone: left thumb moves (push far to sprint), right thumb looks, and the buttons do the rest.</p>
        <div class="row"><button class="btn" data-p="open" data-id="${pdata.fromTitle ? 'close' : 'pause'}">Back</button></div>`;
    },
    settings() {
      const s = api.settings();
      const pad = api.pad();
      return `<div class="bar"><div><p class="eyebrow">Settings</p><h2 id="panel-title">Make it yours</h2></div></div>
        <div class="settings">
          <label for="set-sens">Look sensitivity <span class="num" id="set-sens-v">${s.sens.toFixed(1)}×</span></label>
          <input id="set-sens" type="range" min="0.3" max="2.5" step="0.1" value="${s.sens}" data-set="sens">
          <label for="set-quality">Graphics</label>
          <select id="set-quality" data-set="quality">
            ${[['auto', 'Automatic'], ['0', 'High'], ['1', 'Medium'], ['2', 'Low (fastest)']].map(([v, n]) => `<option value="${v}" ${String(s.quality) === v ? 'selected' : ''}>${n}</option>`).join('')}
          </select>
          <label for="set-music">Music volume <span class="num" id="set-music-v">${Math.round((s.music ?? 0.7) * 100)}%</span></label>
          <input id="set-music" type="range" min="0" max="1" step="0.05" value="${s.music ?? 0.7}" data-set="music">
          <label class="check"><input id="set-invert" type="checkbox" data-set="invert" ${s.invert ? 'checked' : ''}> Invert vertical look</label>
          <label class="check"><input id="set-shake" type="checkbox" data-set="shake" ${s.shake ? 'checked' : ''}> Screen shake</label>
          <label class="check"><input id="set-mute" type="checkbox" data-set="mute" ${s.mute ? 'checked' : ''}> Mute sound</label>
          <label class="check"><input id="set-hints" type="checkbox" data-set="hints" ${s.hints ? 'checked' : ''}> Show key hints on screen</label>
        </div>
        <h3 class="section">Controller</h3>
        <p class="muted">${pad.available ? (pad.id ? `Connected: ${esc(pad.id.replace(/\s*\(.*$/, ''))}.` : 'Plug in or wake a controller and press any button on it.') : 'This page is not allowed to read controllers. Open the game in its own browser tab.'} Left stick moves and the right stick looks. In menus the left stick moves a cursor, the right stick scrolls, the D-pad steps between buttons, A or Cross presses and B or Circle goes back. Buttons are shown as Xbox / PlayStation.</p>
        <div class="padbinds">${PAD_ACTIONS.map(([id, label]) => `<div class="padrow"><span>${esc(label)}</span><button class="btn ghost small" data-p="padbind" data-id="${id}">${pad.capturing === id ? 'Press a button…' : esc(pad.label(id))}</button></div>`).join('')}</div>
        <div class="row"><button class="link" data-p="padreset">Reset controller buttons</button></div>
        <div class="row"><button class="btn" data-p="open" data-id="${pdata.fromTitle ? 'close' : 'pause'}">Done</button></div>`;
    },
  };

  let lastPanel = null;
  function renderPanel() {
    if (!panel) return;
    const fresh = lastPanel !== panel;
    const keepScroll = fresh ? 0 : panelEl.querySelector('.sheet')?.scrollTop ?? 0;
    lastPanel = panel;
    queueMicrotask(() => { const sh = panelEl.querySelector('.sheet'); if (sh && keepScroll) sh.scrollTop = keepScroll; });
    const fn = PANELS[panel];
    panelEl.innerHTML = `<div class="sheet ${panel} mood-${panelMood()}${fresh ? ' is-new' : ''}" role="dialog" aria-modal="true" aria-labelledby="panel-title" tabindex="-1">
      ${notice ? `<p class="notice" role="status">${esc(notice)}</p>` : ''}${fn ? fn() : ''}</div>`;
  }

  function done(result, sound = 'cash') {
    if (result.ok) { notice = ''; api.audio.play(sound); api.persist(); api.onCampaignChange(); } else notice = result.reason;
    renderPanel();
  }

  panelEl.addEventListener('click', (e) => {
    if (e.target === panelEl && panel !== 'pause') { closePanel(); return; }
    const btn = e.target.closest('[data-p]');
    if (!btn) return;
    api.audio.unlock();
    const act = btn.dataset.p, id = btn.dataset.id;
    const camp = c();
    if (act !== 'buy' && act !== 'gun' && act !== 'upgrade' && act !== 'invest' && act !== 'plugbuy') api.audio.play('ui');
    if (act === 'close') closePanel();
    else if (act === 'buy') done(R.buy(camp, id));
    else if (act === 'gun') {
      const r = R.buyGun(camp, id);
      done(r);
      // Tess says what an unlock is for
      if (r.ok) { notice = `Tess: “The ${GUNS[id].name.toLowerCase()} is on my books. It turns up in weapons caches from now on, and you can take it down as your loadout.”`; renderPanel(); }
    }
    else if (act === 'loadout') { const r = R.setLoadout(camp, id); if (r.ok) { notice = `Loadout: the ${GUNS[id].name.toLowerCase()} goes down with you.`; api.persist(); } else notice = r.reason; renderPanel(); }
    else if (act === 'upgrade') done(R.buyUpgrade(camp, id));
    else if (act === 'plugbuy') done(R.buyPlugin(camp, id));
    else if (act === 'plugfit') done(R.fitPlugin(camp, id), 'heal');
    else if (act === 'plugpull') done(R.pullPlugin(camp, id), 'ui');
    else if (act === 'invest') done(R.invest(camp, id));
    else if (act === 'treat') done(R.treat(camp), 'heal');
    else if (act === 'scrub') done(R.scrubWarden(camp));
    else if (act === 'deposit') done(R.deposit(camp, id === 'all' ? camp.cash : Math.min(+id, camp.cash)), 'loot');
    else if (act === 'withdraw') done(R.withdraw(camp), 'loot');
    else if (act === 'contra') {
      const r = R.useContraband(camp, id, btn.dataset.use);
      if (r.ok) { api.audio.play(btn.dataset.use === 'sell' ? 'cash' : 'chapter'); api.persist(); api.onCampaignChange(); notice = r.message; } else notice = r.reason;
      renderPanel();
    }
    else if (act === 'ask') { pdata.ask = +id; pdata.asked = [...new Set([...(pdata.asked || []), +id])]; renderPanel(); }
    else if (act === 'ledger') { const r = R.chooseLedger(camp, id); done(r, 'chapter'); if (r.ok) { panel = 'talk'; renderPanel(); } }
    else if (act === 'jobs') { panel = 'jobs'; pdata = {}; renderPanel(); }
    else if (act === 'pick') { panel = 'jobs'; pdata = { pick: id }; renderPanel(); }
    else if (act === 'route') { closePanel(); api.startRoute(+id); }
    else if (act === 'unpick') { pdata = {}; renderPanel(); }
    else if (act === 'ride') { const was = panel; panel = null; panelEl.hidden = true; panelEl.innerHTML = ''; if (!api.startRide(id)) { panel = was; panelEl.hidden = false; renderPanel(); } }
    else if (act === 'open') { if (id === 'close') closePanel(); else { const keep = pdata.fromTitle; panel = id; pdata = { fromTitle: keep }; renderPanel(); } }
    else if (act === 'padbind') { const pad = api.pad(); if (pad.capturing === id) pad.cancelCapture(); else pad.capture(id, (binds) => { api.setSetting('pad', binds); if (panel === 'settings') renderPanel(); }); renderPanel(); }
    else if (act === 'padreset') { api.pad().cancelCapture(); api.setSetting('pad', null); renderPanel(); }
    else if (act === 'mute') { api.setSetting('mute', !api.settings().mute); renderPanel(); }
    else if (act === 'giveup') { pdata = { giveup: true }; renderPanel(); }
    else if (act === 'giveup-no') { pdata = {}; renderPanel(); }
    else if (act === 'giveup-yes') { panel = null; panelEl.hidden = true; panelEl.innerHTML = ''; api.giveUp(); }
    else if (act === 'quit') { panel = null; panelEl.hidden = true; panelEl.innerHTML = ''; api.quitToTitle(); }
  });
  panelEl.addEventListener('input', (e) => {
    const el = e.target.closest('[data-set]');
    if (!el) return;
    const key = el.dataset.set;
    const value = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value === 'auto' ? 'auto' : Number(el.value);
    api.setSetting(key, value);
    if (key === 'music') { const v = panelEl.querySelector('#set-music-v'); if (v) v.textContent = `${Math.round(Number(value) * 100)}%`; }
    if (key === 'sens') { const v = panelEl.querySelector('#set-sens-v'); if (v) v.textContent = `${Number(value).toFixed(1)}×`; }
  });

  return {
    show, hide, flash, openPanel, closePanel, renderPanel,
    get screen() { return screen; },
    get panel() { return panel; },
    setLoading(progress, error) { if (screen === 'loading') { data = { progress, error }; render(); } },
  };
}

// ---- shortcuts (SHORTCUTS in content.js; rules.js keeps them)

/** The route screen: the stratum's open shortcuts, and the ones this trip opened or found. */
function shortcutNote(camp, r) {
  const open = R.openShortcuts(camp, r.st), out = [];
  if (open.length) out.push(`Shortcuts open here: ${open.map((k) => k.name).join(' · ')}${r.shortcut ? ` (this trip used ${SHORTCUTS[r.shortcut]?.name})` : ''}.`);
  const opened = (r.shortcutsOpened || []).filter((k) => SHORTCUTS[k]);
  if (opened.length) out.push(`Opened on this trip, and staying open: ${opened.map((k) => SHORTCUTS[k].name).join(' · ')}.`);
  return out.map((t) => `<p class="shortcuts-open">${esc(t)}</p>`).join('');
}
/** The journal: every shortcut opened, with the trip it opened on, and the leads still sealed. */
function shortcutJournal(camp) {
  const open = R.openShortcuts(camp), leads = (camp.shortcutLeads || []).filter((k) => SHORTCUTS[k]);
  if (!open.length && !leads.length) return '';
  const strat = (k) => ROUTE.strata[k.st]?.name || '';
  return `<h3 class="section">Shortcuts (${open.length} of ${Object.keys(SHORTCUTS).length} open)</h3><ol class="journal">${open.map((k) => `<li><strong>${esc(k.name)}</strong>, ${esc(strat(k))}. Opened on trip ${k.n}. ${esc(k.door.brief)}</li>`).join('')}${leads.map((id) => `<li class="muted"><strong>${esc(SHORTCUTS[id].name)}</strong>, ${esc(strat(SHORTCUTS[id]))}. Found, still sealed. ${esc(SHORTCUTS[id].sealed)}</li>`).join('')}</ol>`;
}
