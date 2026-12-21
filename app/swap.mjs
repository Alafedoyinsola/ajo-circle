// The circle's arithmetic. Plain code, so the rules hold whatever a model says.
export const MONTHS = ['March', 'April', 'May', 'June', 'July'];
const at = m => MONTHS.indexOf(m);

// order: { March: 'dele', ... }   movedLater: names already moved later this round   lastBefore: who collected last in the previous round
export function candidates({ order, movedLater, lastBefore }, who, want, latest) {
  const from = MONTHS.find(m => order[m] === who);
  if (!from || at(want) < 0 || at(latest) < 0 || at(want) >= at(from)) return { from, open: [], blocked: [] };
  const open = [], blocked = [];
  for (const month of MONTHS.slice(at(want), Math.min(at(latest), at(from) - 1) + 1)) {
    const holder = order[month];
    const rule = holder === lastBefore ? 2 : movedLater.includes(holder) ? 3 : 0;
    (rule ? blocked : open).push({ month, holder, ...(rule && { rule }) });
  }
  return { from, open, blocked };
}
export function applySwap(plan, who, month) {
  const from = MONTHS.find(m => plan.order[m] === who), holder = plan.order[month];
  return { ...plan, order: { ...plan.order, [month]: who, [from]: holder }, movedLater: [...plan.movedLater, holder] };
}
