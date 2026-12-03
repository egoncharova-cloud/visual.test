const fs = require('node:fs');
const crypto = require('node:crypto');
function record(event, file = process.env.VC_EVENTS_FILE) {
  if (!file) return;
  const entry = { at: new Date().toISOString(), level: 'info', attempt: Number(process.env.VC_CAPTURE_ATTEMPT || 1), ...event };
  try { fs.appendFileSync(file, JSON.stringify(entry) + '\n'); } catch { /* Диагностика не должна останавливать съёмку. */ }
  return entry;
}
function start(event, file) {
  const span = crypto.randomUUID(), began = performance.now();
  record({ ...event, span, status: 'start' }, file);
  return (result = {}) => record({ ...event, span, status: 'done', durationMs: Math.round(performance.now() - began), ...result }, file);
}
async function measure(event, fn) {
  const finish = start(event);
  try { const result = await fn(); finish(); return result; }
  catch (error) { finish({ status:'error', level:'error', message:event.message + ': ' + error.message }); throw error; }
}
const cache = new Map();
function read(file) {
  if (!fs.existsSync(file)) return [];
  const size=fs.statSync(file).size;
  let item=cache.get(file);
  if(!item || size<item.position) {item={position:0,carry:'',events:[]};cache.set(file,item);}
  if(size>item.position){const buffer=Buffer.alloc(size-item.position),fd=fs.openSync(file,'r');try{fs.readSync(fd,buffer,0,buffer.length,item.position)}finally{fs.closeSync(fd)}item.position=size;const lines=(item.carry+buffer.toString('utf8')).split('\n');item.carry=lines.pop();for(const line of lines)try{item.events.push({...JSON.parse(line),index:item.events.length+1})}catch{}}
  if(cache.size>10)for(const key of cache.keys()){if(key!==file){cache.delete(key);break}}
  return item.events;
}
function summarize(events) {
  const active = new Map(), shots = new Map(), timings = {}, issues = [], retries = [];
  let totalShots = 0, pageCount = 0, lastAt = null;
  for (const event of events) {
    lastAt = event.at;
    if (event.totalShots !== undefined) totalShots = event.totalShots;
    if (event.pageCount !== undefined) pageCount = event.pageCount;
    if (event.span && event.status === 'start') active.set(event.span, event);
    if (event.span && ['done','error'].includes(event.status)) active.delete(event.span);
    if(event.step==='page' && event.status!=='start')for(const [key,value]of active)if(value.url===event.url&&value.viewport===event.viewport)active.delete(key);
    if (event.step === 'retry') { retries.push(event); if (event.phase === 'capture' && event.resetShots!==false) shots.clear(); }
    if (event.step === 'screenshot' && event.status === 'done') shots.set(event.url + '|' + event.viewport, event);
    if (event.level === 'error' || event.status === 'error') issues.push(event);
    if (event.timing && Number.isFinite(event.durationMs)) timings[event.timing] = (timings[event.timing] || 0) + event.durationMs;
  }
  const slow = events.filter(event => event.status !== 'start' && event.durationMs >= 10000 && event.timing).sort((a,b) => b.durationMs-a.durationMs).slice(0,10);
  return { active:[...active.values()].at(-1) || null, lastAt, completedShots:shots.size, totalShots, pageCount, timings, errors:issues.length, retries:retries.length, slow };
}
const summaries = new WeakMap();
function snapshot(file){const events=read(file);let summary=summaries.get(events);if(!summary||summary.length!==events.length){summary={length:events.length,value:summarize(events)};summaries.set(events,summary)}return {events,summary:summary.value};}
function text(events){return events.map(event=>`${new Date(event.at).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow',hour12:false})} МСК · ${event.level==='error'?'ОШИБКА':event.level==='warning'?'ПРЕДУПРЕЖДЕНИЕ':event.status==='start'?'НАЧАЛО':'СОБЫТИЕ'} · ${event.viewport==='Mobile'?'Телефон':event.viewport==='Desktop'?'Компьютер':''} ${event.url||''} · ${event.message}${Number.isFinite(event.durationMs)?' · '+(event.durationMs/1000).toFixed(2)+' с':''}`).join('\n');}
module.exports = { record, start, measure, read, summarize, snapshot, text };
