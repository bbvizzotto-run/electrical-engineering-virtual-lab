// Run state of the widgets (what a widget shows during and after a run), apart from the document: a value, a series, a pressed flag. Pure, no DOM.
// The symbol renderers of a workspace read it by component id, so a redraw of the Canvas keeps showing the last state; whoever feeds the
// widgets (a run, a test) writes it and asks the view to refresh the live nodes. Nothing here is saved with the model.

export function createRunState() {
  const states = new Map(), params = new Map(), listeners = new Set();
  const notify = (ids) => { for (const fn of listeners) fn(ids); };
  return {
    get: (id) => states.get(id) ?? null,
    /** Set the state of several widgets at once: {id: state}. Listeners are told once with the ids. */
    setMany(map) { const ids = Object.keys(map); for (const id of ids) states.set(id, map[id]); if (ids.length) notify(ids); },
    /** Values the last run used for the parameters, {id: {...}}: the document may hold expressions, such as `initial = N`. Forgotten by clear(). */
    setParams(map) { const ids = Object.keys(map); for (const id of ids) params.set(id, map[id]); if (ids.length) notify(ids); },
    paramsOf: (id) => params.get(id) ?? null,
    /** Forget every state (a new run, a restart): the widgets go back to what their parameters say. */
    clear() { const ids = [...new Set([...states.keys(), ...params.keys()])]; states.clear(); params.clear(); if (ids.length) notify(ids); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    get size() { return states.size; },
  };
}
/** The run state of the page's widgets (one Canvas per page). */
export const widgetRunState = createRunState();
