import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { CLIENT_PRIVACY_NOTICE_VERSION } from '../src/lib/privacy-consent.js';

// Opt-in: cria dados só em um banco de teste indicado explicitamente.
// Todo campo interno recebe o marcador; nenhuma resposta ao cliente pode trazê-lo.
// As rotas vêm do contrato da API, então rota nova entra na conferência sozinha.
test('portal do cliente e contas internas: as respostas trazem só os campos previstos', {
  skip: !process.env.CLIENT_VIEW_TEST_DATABASE_URL
}, async t => {
  const databaseUrl = new URL(process.env.CLIENT_VIEW_TEST_DATABASE_URL);
  assert.match(databaseUrl.pathname, /_test$/);
  process.env.DATABASE_URL = databaseUrl.toString();
  const { default: prisma } = await import('../src/lib/prisma.js');
  const { default: app } = await import('../src/app.js');
  const { encryptSignatureToken } = await import('../src/lib/signature-token.js');
  const { sendApprovedReportNotifications } = await import('../src/routes/resources/reports.js');
  const suffix = randomUUID();
  const cnpj = String(Date.now()).padStart(14, '0').slice(-14);
  const clientEmail = `portal-${suffix}@example.com`;
  const mark = name => `INTERNO_${name}_${suffix}`;
  const hash = value => createHash('sha256').update(value).digest('hex');
  const jobRole = await prisma.jobRole.create({ data: { name: `Cargo ${suffix}`, normalizedKey: `cargo ${suffix}` } });
  const createCollaborator = name => prisma.collaborator.create({ data: {
    code: `${name}-${suffix}`, name: `Pessoa ${name}`, jobRoleId: jobRole.id, cpf: mark(`${name}Cpf`), email: mark(`${name}Email`),
    registrationNumber: mark(`${name}Matricula`), signatureImage: `data:image/png;base64,${mark('assinatura')}`, efetivoNote: mark('nota'),
    workforceSector: mark('setor'), skillLevels: { [mark('habilidade')]: 2 }, rhEmploymentId: mark(`${name}Rh`)
  } });
  const collaborators = [await createCollaborator('equipe'), await createCollaborator('lider'), await createCollaborator('autor')];
  const createUser = (name, role, accountType, moduleRole, extra = {}) => prisma.user.create({ data: {
    username: mark(`${name}Login`), name: `Nome ${name}`, email: mark(`${name}Email`), passwordHash: mark('senha'), role, accountType,
    moduleRoles: { create: { module: 'RDO', role: moduleRole } }, ...extra
  } });
  const users = [
    await createUser('gestor', 'MANAGER', 'ADMIN', 'RDO_MANAGER'),
    await createUser('autor', 'COLLABORATOR', 'INTERNAL', 'RDO_COLLABORATOR', { collaboratorId: collaborators[2].id }),
    await createUser('cliente', 'CLIENT', 'CLIENT', 'RDO_CLIENT', { username: cnpj, email: clientEmail, privacyPolicyVersion: CLIENT_PRIVACY_NOTICE_VERSION })
  ];
  const [manager, author, client] = users;
  const project = await prisma.project.create({ data: {
    code: `portal-${suffix}`, name: 'Projeto teste', clientName: 'Cliente teste', clientCnpj: cnpj, clientEmailPrimary: clientEmail,
    contractCode: '', location: 'Obra', operatorId: collaborators[1].id, defaultReportResponsibleUserId: manager.id,
    integrationDefaults: { a: mark('integracao') }, commercialProposalSync: { a: mark('proposta') }, commercialScopeImport: { a: mark('escopo') },
    plannedHoursResolution: { a: mark('horas') }, laborSleepModeByCollaborator: { [mark('pernoite')]: 'HOME' }, acompanhamentoCardName: mark('card'),
    authorizedUsers: { create: { userId: author.id } }
  } });
  const createReport = (sequenceNumber, status) => prisma.report.create({ data: {
    projectId: project.id, createdByUserId: author.id, reviewedByUserId: manager.id, reportType: 'RDO', sequenceNumber, status,
    reportDate: new Date(`2026-12-0${sequenceNumber}`), arrivalTime: '08:00', departureTime: '17:00', lunchBreak: '01:00', daytimeCount: 1,
    reviewNotes: mark('devolucao'), zapsignDocToken: mark('zapsign'), contributionAssignments: { a: mark('contribuicao') }, pendingDerivedTypes: [mark('pendentes')],
    specialConditions: {
      workLocation: 'Obra', internalStandby: true, internalStandbyDetails: { motivo: mark('pausa') },
      __leaderSnapshot: { signatureImage: mark('lider') }, __editOriginalSnapshot: { a: mark('edicao') }
    },
    collaborators: { create: { collaboratorId: collaborators[0].id } },
    services: { create: { serviceType: 'limpeza', system: 'SYS-01', finalized: true, extraData: { __serviceLinkKey: mark('vinculo') } } }
  } });
  const createSignature = async (report, signerEmail, status, token) => {
    const version = await prisma.reportVersion.upsert({
      where: { reportId_versionNumber: { reportId: report.id, versionNumber: 1 } }, update: {},
      create: { reportId: report.id, versionNumber: 1, sourcePdfUrl: mark('pdf'), sourceDocumentHash: 'h' }
    });
    return prisma.reportSignature.create({ data: {
      reportId: report.id, versionId: version.id, signerName: 'Assinante', signerEmail, signerRole: 'CLIENT', status, sourceDocumentHash: 'h',
      signedAt: status === 'SIGNED' ? new Date() : null, tokenHash: token ? hash(token) : mark(`token${report.sequenceNumber}`),
      tokenExpiresAt: new Date(Date.now() + 600_000),
      ...(token ? encryptSignatureToken(token) : { tokenEncrypted: mark('cifrado'), tokenIv: mark('iv'), tokenAuthTag: mark('tag') }),
      ipAddress: mark('ip'), userAgent: mark('navegador'), signatureImageDataUrl: mark('imagem')
    } });
  };
  const signed = await createReport(1, 'SIGNED');
  await createSignature(signed, 'outro@example.com', 'SIGNED');
  await prisma.clientReportReview.create({ data: {
    reportId: signed.id, clientUserId: client.id, action: 'APPROVED', ipAddress: mark('ip'), userAgent: mark('navegador')
  } });
  const toReview = await createReport(2, 'APPROVED');
  const toReject = await createReport(3, 'APPROVED');
  const publicToken = randomUUID();
  await createSignature(toReject, clientEmail, 'PENDING', publicToken);

  const sessions = new Map(users.map(user => [user, randomUUID()]));
  await prisma.userSession.createMany({ data: users.map(user => ({
    userId: user.id, tokenHash: hash(sessions.get(user)), expiresAt: new Date(Date.now() + 600_000)
  })) });
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.report.deleteMany({ where: { projectId: project.id } });
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.user.deleteMany({ where: { id: { in: users.map(user => user.id) } } });
    await prisma.collaborator.deleteMany({ where: { id: { in: collaborators.map(item => item.id) } } });
    await prisma.jobRole.delete({ where: { id: jobRole.id } });
    await prisma.$disconnect();
  });
  const request = async (path, { body, method = body ? 'POST' : 'GET', as = client } = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method, redirect: 'manual',
      headers: { 'Content-Type': 'application/json', ...(as ? { Authorization: `Bearer ${sessions.get(as)}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    return { status: response.status, text: await response.text() };
  };
  const found = {};
  const inspect = (label, text) => {
    const names = [...new Set([...text.matchAll(/INTERNO_([A-Za-z0-9]+)_/g)].map(match => match[1]))];
    if (names.length) found[label] = names;
  };

  // O e-mail de aprovação reaproveita o link de assinatura já enviado.
  const emails = [];
  await sendApprovedReportNotifications(toReject, { missingMailerConfig: [], mailer: async email => { emails.push(email); } });
  assert.deepEqual(emails.map(email => email.to), [clientEmail]);
  assert.ok(JSON.stringify(emails[0]).includes(`/assinar/${publicToken}`), 'o e-mail deveria trazer o link de assinatura');

  const { paths } = JSON.parse(readFileSync(new URL('../../docs/api/openapi.internal.json', import.meta.url), 'utf8'));
  const answered = new Set();
  for (const [path, operations] of Object.entries(paths)) {
    if (!operations.get) continue;
    for (const id of path.includes('{') ? [signed.id, project.id] : [null]) {
      const response = await request(path.replace(/\{[^}]+\}/g, id));
      if (response.status !== 200) continue;
      answered.add(path);
      inspect(`GET ${path}`, response.text);
    }
  }
  for (const path of ['/api/rdo/reports', '/api/rdo/reports/{id}', '/api/rdo/reports/{id}/signatures', '/api/rdo/projects']) {
    assert.ok(answered.has(path), `o cliente deveria receber 200 em ${path}`);
  }
  for (const query of ['summary=true', 'page=1&pageSize=20', 'page=1&pageSize=20&summary=true', `projectId=${project.id}`]) {
    const response = await request(`/api/rdo/reports?${query}`);
    assert.equal(response.status, 200, response.text);
    assert.match(response.text, /Pessoa equipe/);
    inspect(`GET /api/rdo/reports?${query}`, response.text);
  }
  const review = await request(`/api/rdo/reports/${toReview.id}/client-review`, { body: { action: 'REJECTED', comment: 'Corrigir' } });
  assert.equal(review.status, 200, review.text);
  inspect('POST client-review', review.text);
  const rejection = await request(`/api/rdo/reports/public-sign/${publicToken}/reject`, { body: { comment: 'Corrigir' }, as: null });
  assert.equal(rejection.status, 200, rejection.text);
  assert.equal(JSON.parse(rejection.text).report.id, toReject.id);
  assert.doesNotMatch(rejection.text, /token(Hash|Encrypted|Iv|AuthTag)/);
  inspect('POST public-sign/reject', rejection.text);

  assert.deepEqual(found, {});

  // O recado da devolução também não é encontrado pela busca do cliente; a descrição, sim.
  const searchTotal = async (term, as) => JSON.parse((await request(
    `/api/rdo/reports?page=1&pageSize=20&summary=true&search=${encodeURIComponent(term)}`, { as }
  )).text).pagination.total;
  assert.equal(await searchTotal('devolucao', client), 0);
  assert.equal(await searchTotal('devolucao', manager), 3);
  assert.equal(await searchTotal('SYS-01', client), 3);

  // Contas internas: dos colegas, só a identificação; do projeto e das assinaturas, o que as telas mostram.
  const registry = /INTERNO_((equipe|lider)(Cpf|Email|Matricula|Rh)|autor(Cpf|Email|Login|Matricula|Rh)|gestor(Email|Login)|assinatura|nota|setor|habilidade|lider|token\d|ip|navegador|zapsign|pdf)_/;
  const proposal = /INTERNO_(integracao|proposta|escopo|horas|pernoite|card)_|"proposalPercentage"/;
  const internalPaths = [
    '/bootstrap/new-report', `/bootstrap/report-detail/${signed.id}`, '/projects', `/reports/${signed.id}`,
    '/reports?page=1&pageSize=20', '/reports?page=1&pageSize=20&summary=true'
  ];
  const draft = await request('/api/rdo/drafts', { as: author, body: { projectId: project.id, reportDate: '2026-12-09', payload: {} } });
  assert.equal(draft.status, 201, draft.text);
  assert.match(draft.text, /Projeto teste/);
  assert.doesNotMatch(draft.text, proposal);
  for (const [as, paths] of [[author, [...internalPaths, '/drafts', '/collaborators']], [manager, internalPaths]]) {
    for (const path of paths) {
      const response = await request(`/api/rdo${path}`, { as });
      assert.equal(response.status, 200, `${path}: ${response.text}`);
      assert.match(response.text, /Pessoa (equipe|lider)|Projeto teste/, path);
      assert.doesNotMatch(response.text, registry, path);
      assert.doesNotMatch(response.text, proposal, path);
    }
  }
  const { collaborators: options } = JSON.parse((await request('/api/rdo/bootstrap/new-report', { as: author })).text);
  const { id, code, name } = collaborators[0];
  const { jobRole: role, ...option } = options.find(item => item.id === id);
  assert.equal(role.name, jobRole.name);
  assert.deepEqual(option, { id, code, name, jobRoleId: jobRole.id, isActive: true, role: jobRole.name, currentRoleName: jobRole.name });

  // Quem edita o cadastro continua recebendo tudo.
  for (const path of ['/collaborators', '/bootstrap/gestor?section=equipe']) {
    const response = await request(`/api/rdo${path}`, { as: manager });
    assert.equal(response.status, 200, response.text);
    assert.ok(response.text.includes(mark('equipeCpf')), path);
  }

  const panel = await request('/api/rdo/bootstrap/gestor?section=projetos', { as: manager });
  assert.match(panel.text, /Projeto teste/);
  assert.doesNotMatch(panel.text, proposal);

  // A resposta de uma alteração também sai sem a assinatura, que continua gravada.
  const renumbered = await request(`/api/rdo/reports/${toReview.id}/sequence`, { as: manager, method: 'PATCH', body: { sequenceNumber: 9 } });
  assert.equal(renumbered.status, 200, renumbered.text);
  assert.doesNotMatch(renumbered.text, registry);
  const stored = await prisma.report.findUniqueOrThrow({ where: { id: toReview.id } });
  assert.equal(stored.specialConditions.__leaderSnapshot.signatureImage, mark('lider'));
});
