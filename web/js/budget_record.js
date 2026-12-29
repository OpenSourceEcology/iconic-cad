// Project files opt in to retaining and sharing the planner assumptions.
const keys = ['budget','crew','days','hours','rate','beds','green','whole'];
const allowances = ['concrete','insulation','roof','floor','opening','finish','growing','site','extraHours'];
export function budgetRecord(input) {
  if (!input || ![0,1].includes(input.whole) || ![0,1].includes(input.green)) return;
  const fields = input.whole ? [...keys,...allowances] : keys;
  if (fields.some(k=>!Number.isFinite(input[k]) || input[k]<0 || input[k]>1e10)) return;
  if (['crew','days','beds'].some(k=>!Number.isInteger(input[k])) || !input.crew || !input.days || !input.hours) return;
  return Object.fromEntries(fields.map(k=>[k,input[k]]));
}
