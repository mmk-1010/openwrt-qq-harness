import { connect } from 'node:net';

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--ip')) {
  console.error('只支持默认状态或 --ip');
  process.exit(2);
}
const socket = connect('/data/dsh/storages/router-status/query.sock');
let data = '';
function fail(message) {
  if (!process.exitCode) console.error(message);
  process.exitCode = 1;
  socket.destroy();
}
function duration(seconds) {
  if (!Number.isFinite(seconds)) return null;
  return Math.floor(seconds/86400)+'天'+Math.floor(seconds/3600%24)+'小时'+Math.floor(seconds/60%60)+'分钟';
}
socket.setEncoding('utf8');
socket.setTimeout(10000, () => fail('路由器状态查询超时，当前状态未知。'));
socket.on('error', () => fail('路由器状态服务暂不可用。'));
socket.on('data', chunk => {
  data += chunk;
  if (data.length > 4096) fail('状态数据异常。');
});
socket.on('end', () => {
  let m;
  try { m = JSON.parse(data); } catch { return fail('没有取得有效的路由器状态。'); }
  if (m?.error || !Number.isSafeInteger(m?.epoch) || Math.abs(Date.now()/1000-m.epoch)>30)
    return fail('未能取得新鲜的路由器数据，无法判断当前状态。');
  const shown = {
    '采样时间（北京时间）':new Date((m.epoch+28800)*1000).toISOString().slice(0,19).replace('T',' '),
    '路由器运行时间':duration(m.uptimeSec),
    'CPU占用%':m.cpuPct, '负载（1、5、15分钟）':m.load1_5_15, '最高温度℃':m.maxTempC,
    '内存使用%':m.ramUsedPct, '可写分区使用%':m.overlayUsedPct,
    'WAN已连接':m.wanUp, 'WAN在线时间':m.wanUp ? duration(m.wanUptimeSec) : null,
    'WAN下载Mbps':m.downMbps, 'WAN上传Mbps':m.upMbps,
    'OpenClash已启用':m.openClashEnabled, 'Clash核心进程在运行':m.clashProcess
  };
  if (args[0] === '--ip') {
    shown['WAN接口IPv4'] = m.wanIPv4;
    shown['路由器上次记录的外网IPv4（未实时核验）'] = m.lastExternalIPv4;
  }
  console.log(JSON.stringify(shown, null, 2));
});
