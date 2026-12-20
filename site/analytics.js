// Anonymous visit counts with GoatCounter (https://www.goatcounter.com): no cookies and nothing personal, only visits
// and the few named actions below. It runs on the official site only, so local copies, forks and the Claude version
// send nothing, and it stays off when the browser asks not to be tracked (Do Not Track or Global Privacy Control).
// Forks: point SITE at your own GoatCounter site and HOST at your domain.
{
  const SITE = 'https://halation.goatcounter.com/count', HOST = 'ar13x3.github.io';
  const on = location.hostname === HOST && navigator.doNotTrack !== '1' && navigator.globalPrivacyControl !== true;
  const waiting = [], last = {}, send = e => { try { window.goatcounter.count(e); } catch {} };
  if (on) {
    const title = document.title;
    window.goatcounter = { path: () => location.pathname, title: () => title };
    const s = document.createElement('script'); s.async = true; s.src = 'https://gc.zgo.at/count.js'; s.dataset.goatcounter = SITE;
    s.onload = () => { for (const e of waiting.splice(0)) send(e); };
    document.head.append(s);
  }
  // count a named action once, however many times it is repeated within a few seconds
  const track = (name, title) => {
    const now = Date.now(); if (!on || now - (last[name] || 0) < 3000) return; last[name] = now;
    const e = { path: 'nye-spots/' + name, title, event: true }; window.goatcounter.count ? send(e) : waiting.push(e);
  };
  for (const [id, title] of [['play', 'Played the midnight show'], ['look', 'Looked from a spot'], ['dir', 'Opened directions']])
    document.getElementById(id).addEventListener('click', () => track({ play: 'show', look: 'look', dir: 'directions' }[id], title));
  document.getElementById('counts').hidden = !on;
}
