// Own-alliance reads reuse the single installed main-thread request queue.
function ownAllianceQuote(value) {
  return '"' + String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}
rpc.exports.queueOwnAllianceRead = function(command, ids) {
  if (!['al.rank','get.new.user.info'].includes(command) || !Array.isArray(ids) || !ids.length || ids.length > 20) throw new Error('Invalid own-alliance request batch');
  const pattern = command === 'al.rank' ? /^[a-f0-9]{32}$/i : /^\d{1,24}$/;
  if (ids.some(id => typeof id !== 'string' || !pattern.test(id)) || (command === 'al.rank' && ids.length !== 1)) throw new Error('Invalid exact identity');
  const chunk = 'if not _G.SFSNetwork or not _G.SFSNetwork.SendMessage then error("SFSNetwork.SendMessage unavailable") end\n' + ids.map(id => 'pcall(function() _G.SFSNetwork.SendMessage('+ownAllianceQuote(command)+', '+ownAllianceQuote(id)+') end)').join('\n');
  const requestId=directDuelNextRequestId++;
  directDuelQueue.push({requestId,mode:'own-alliance',commands:[command],chunk,tries:0});
  return {requestId,requestCount:ids.length};
};
rpc.exports.cancelOwnAllianceReads = function(ids) {
  const owned=new Set(Array.isArray(ids)?ids:[]);
  const before=directDuelQueue.length;
  directDuelQueue=directDuelQueue.filter(item=>item.mode!=='own-alliance'||!owned.has(item.requestId));
  return {cancelled:before-directDuelQueue.length};
};
