const { test } = require('node:test');
const assert = require('node:assert/strict');
const workflow = require('../whatsapp-ai-agent-lead-capture.json');
const nodes = new Map(workflow.nodes.map(node => [node.name, node]));
const step = nodes.get('Qualificar contato');
const qualify = new Function('$json', step.parameters.jsCode);

for (const [message, score, stage] of [
  ['Olá', 0, 'informativo'],
  ['Qual o PREÇO?', 30, 'interessado'],
  ['Vou contratar hoje', 70, 'prioritario'],
  ['Quero fechar o orçamento agora', 100, 'prioritario'],
  ['Não quero contratar agora', 0, 'nao_contatar'],
]) {
  test(message, () => {
    const { json } = qualify({ senderId: '+55 (11) 99999-0000', messageText: message });
    assert.equal(json.senderId, '5511999990000');
    assert.equal(json.score, score);
    assert.equal(json.stage, stage);
  });
}

test('rejeita telefone inválido', () => {
  assert.throws(() => qualify({ senderId: 'x' }), /inválido/);
});

test('neutraliza fórmulas e descarta campos alheios à planilha', () => {
  const { json } = qualify({ senderId: '5511999990000', senderName: ' =1', messageText: '+2', token: 'demo' });
  assert.equal(json.senderName, "' =1");
  assert.equal(json.lastMessage, "'+2");
  assert.ok(!('token' in json));
});

test('liga a qualificação ao upsert por remetente e preserva o envio', () => {
  const targets = name => workflow.connections[name].main[0].map(link => link.node);
  assert.deepEqual(targets('Prepare AI Reply Text'), ['Send WhatsApp Reply', step.name]);
  assert.deepEqual(targets(step.name), ['Log Lead to Google Sheets']);
  const sheet = nodes.get(targets(step.name)[0]).parameters;
  assert.equal(step.parameters.mode, 'runOnceForEachItem');
  assert.equal(sheet.operation, 'appendOrUpdate');
  assert.deepEqual(sheet.columns.matchingColumns, ['sender_wa_id']);
  assert.equal(sheet.columns.value.sender_wa_id, '={{ $json.senderId }}');
  assert.equal(sheet.columns.value.stage, '={{ $json.stage }}');
  for (const [name, ports] of Object.entries(workflow.connections)) {
    assert.ok(nodes.has(name));
    for (const link of Object.values(ports).flat(2)) assert.ok(nodes.has(link.node));
  }
});
