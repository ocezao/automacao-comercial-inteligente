// Executa apenas o código versionado do nó, sem credenciais ou chamadas externas.
const assert = require('node:assert/strict');
const workflow = require('./whatsapp-ai-agent-lead-capture.json');
const node = workflow.nodes.find(item => item.name === 'Qualificar contato');
const qualify = new Function('$json', node.parameters.jsCode);
const contacts = new Map();
const history = [];

for (const [senderId, messageText] of [
  ['+55 (11) 99999-0000', 'Qual o preço?'],
  ['5511999990000', 'Quero contratar hoje'],
  ['5511999990001', 'Quero fechar o orçamento agora'],
  ['5511999990001', 'Não quero contratar agora'],
]) {
  const { json } = qualify({ senderId, messageText });
  const action = contacts.has(json.senderId) ? 'atualizar' : 'inserir';
  contacts.set(json.senderId, json);
  history.push({ mensagem: messageText, pontos: json.score, etapa: json.stage, ação: action });
}

assert.equal(contacts.size, 2);
assert.equal(contacts.get('5511999990000').stage, 'prioritario');
assert.equal(contacts.get('5511999990001').stage, 'nao_contatar');
console.table(history);
console.log(history.length, 'mensagens,', contacts.size, 'contatos em memória.');
