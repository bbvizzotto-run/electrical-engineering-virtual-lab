// Stands for the slide of a lesson around a simulation (assets/js/lesson-start.js): opens frames, keeps what they say and gives them a
// start, as EEVL Lecture does. Used by scripts/check-fastsim-lesson-browser.mjs.
const messages = [];
const frames = new Map(), groups = new Map();
addEventListener('message', (event) => {
  const id = [...frames].find(([, frame]) => frame.contentWindow === event.source)?.[0];
  messages.push({id, data: event.data});
});
window.__lesson = {
  messages,
  /** A frame of `width` × `height` px with this address. */
  open(id, src, width = 852, height = 378) {
    const frame = document.createElement('iframe');
    frame.title = id;
    frame.style.cssText = `display:block;width:${width}px;height:${height}px;border:1px solid #999;margin:8px`;
    frame.src = src;
    frames.set(id, frame);
    document.getElementById('host').append(frame);
    return true;
  },
  start(id, state, others) { frames.get(id).contentWindow.postMessage({type: 'eevl-lesson-start', state, ...(others !== undefined && {others})}, '*'); return true; },
  /** Stands for other parts of a group: what was asked in it, and what they say. */
  peers(group) {
    const channel = new BroadcastChannel(`eevl-lesson-${group}`), heard = [];
    channel.onmessage = ({data}) => heard.push(data);
    groups.set(group, {channel, heard});
    return true;
  },
  asked(group) { return groups.get(group).heard.findLast((m) => m.type === 'ask')?.id ?? null; },
  say(group, message) { groups.get(group).channel.postMessage({...message, at: performance.timeOrigin + performance.now()}); return true; },
  said(id, type) { return messages.filter((m) => m.id === id && m.data?.type === type).map((m) => m.data); },
  frame: (id) => frames.get(id),
};
document.documentElement.dataset.ready = '1';
