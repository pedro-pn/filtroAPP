export const EMAIL_LOGO_CID = 'filtrovali-logo-colorido';
const PRIVACY_CONTACT = 'privacidade@filtrovali.com.br';

function privacyTextLine() {
  return `Canal de privacidade: ${PRIVACY_CONTACT}`;
}

function privacyHtmlLine() {
  return `<p style="font-size:12px;line-height:1.7;margin:16px 0 0;color:#4b5563">Canal de privacidade: <a href="mailto:${PRIVACY_CONTACT}" style="color:#30503a">${PRIVACY_CONTACT}</a>.</p>`;
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatEmailDate(value) {
  const raw = value instanceof Date ? value.toISOString() : String(value || '');
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('pt-BR');
}

function wrapEmailHtml({ title, intro, body, footer }) {
  return `
<style>
  /* Instrui clientes que suportam color-scheme a não aplicar dark mode automático */
  :root { color-scheme: light only; }

  /* Outlook.com dark mode: injeta [data-ogsc] no body ao ativar dark mode */
  [data-ogsc] .ew-outer  { background-color: #eef4ef !important; }
  [data-ogsc] .ew-header { background-color: #243d2c !important; }
  [data-ogsc] .ew-card   { background-color: #ffffff !important; color: #1a1a1a !important; }
  [data-ogsc] .ew-title  { color: #243d2c !important; }
  [data-ogsc] .ew-intro  { color: #374151 !important; }
  [data-ogsc] .ew-footer { background-color: #f3f6f4 !important; }
  [data-ogsc] .ew-footer-text { color: #6b7280 !important; }

  /* Apple Mail, iOS Mail, Thunderbird — força as mesmas cores no dark mode */
  @media (prefers-color-scheme: dark) {
    .ew-outer  { background-color: #eef4ef !important; }
    .ew-header { background-color: #243d2c !important; }
    .ew-card   { background-color: #ffffff !important; color: #1a1a1a !important; }
    .ew-title  { color: #243d2c !important; }
    .ew-intro  { color: #374151 !important; }
    .ew-footer { background-color: #f3f6f4 !important; }
    .ew-footer-text { color: #6b7280 !important; }
  }
</style>
<table width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef4ef" style="background-color:#eef4ef;font-family:Segoe UI,Arial,sans-serif">
  <tr>
    <td class="ew-outer" align="center" style="padding:32px 16px;background-color:#eef4ef">
      <table width="600" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background-color:#ffffff;border-radius:12px">
        <tr>
          <td class="ew-header" bgcolor="#243d2c" style="background-color:#243d2c;padding:20px 32px;border-radius:12px 12px 0 0">
            <img src="cid:${EMAIL_LOGO_CID}" alt="Filtrovali" width="180" style="display:block;max-width:180px;width:100%;height:auto;border:0">
          </td>
        </tr>
        <tr>
          <td class="ew-card" style="padding:32px;color:#1a1a1a;background-color:#ffffff">
            <h1 class="ew-title" style="font-size:22px;line-height:1.3;margin:0 0 12px;color:#243d2c">${title}</h1>
            <p class="ew-intro" style="font-size:14px;line-height:1.7;margin:0 0 20px;color:#374151">${intro}</p>
            ${body}
            <!--PREFS_PLACEHOLDER-->
          </td>
        </tr>
        <tr>
          <td class="ew-footer" bgcolor="#f3f6f4" style="background-color:#f3f6f4;border-top:3px solid #d1e0d5;padding:20px 32px;border-radius:0 0 12px 12px">
            <p class="ew-footer-text" style="font-size:12px;line-height:1.6;color:#6b7280;margin:0">${footer}</p>
            <p style="font-size:11px;line-height:1.5;color:#9ca3af;margin:8px 0 0">Este e-mail foi gerado automaticamente. Por favor, não responda diretamente a esta mensagem.</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
  `.trim();
}

export function addNotificationPreferencesLink(template, url) {
  if (!url) return template;
  const safeUrl = escapeHtml(url);
  const prefsHtml = `
    <div style="margin-top:20px;padding-top:16px;border-top:1px solid #e5e7eb">
      <a href="${safeUrl}" style="display:inline-block;background:#eef4ef;color:#30503a;text-decoration:none;padding:10px 14px;border-radius:8px;font-weight:700;font-size:13px">Não receber notificações</a>
      <p style="font-size:12px;line-height:1.6;color:#6b7280;margin:10px 0 0">Este link permite alterar apenas suas preferências de notificação.</p>
    </div>`;
  const html = (template.html || '').replace('<!--PREFS_PLACEHOLDER-->', prefsHtml);
  return {
    ...template,
    text: [
      template.text || '',
      '',
      `Não receber notificações: ${url}`,
      'Este link permite alterar apenas suas preferências de notificação.'
    ].filter(Boolean).join('\n'),
    html
  };
}

export function buildTestEmailTemplate({ host, port, user, timestamp }) {
  const title = 'Teste de conexão SMTP';
  const intro = 'Este é um e-mail de teste gerado pelo diagnóstico do sistema Filtrovali.';
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Servidor:</strong> ${host}:${port}</div>
        <div><strong>Conta:</strong> ${user}</div>
        <div><strong>Data:</strong> ${timestamp}</div>
      </div>
    </div>
  `;
  const footer = 'Se você recebeu esta mensagem, a configuração SMTP está funcionando corretamente.';

  return {
    subject: '[Filtrovali] Teste de conexão SMTP',
    text: [
      'Este é um e-mail de teste gerado pelo diagnóstico do sistema Filtrovali.',
      '',
      'Se você recebeu esta mensagem, a configuração SMTP está funcionando corretamente.',
      '',
      `Servidor: ${host}:${port}`,
      `Conta: ${user}`,
      `Data: ${timestamp}`
    ].join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildProjectWorkflowMilestoneEmailTemplate({
  recipientName,
  projectCode,
  projectName,
  clientName,
  stageLabel,
  plannedMobilizationDate,
  headquarters = false,
  milestones = [],
  criticalIssues = [],
  appUrl
}) {
  const dateLabel = headquarters ? 'Início da execução previsto' : 'Mobilização prevista';
  const safeRecipientName = escapeHtml(recipientName || 'responsável');
  const safeProjectCode = escapeHtml(projectCode);
  const safeProjectName = escapeHtml(projectName);
  const safeClientName = escapeHtml(clientName);
  const safeStageLabel = escapeHtml(stageLabel);
  const safeMobilizationDate = escapeHtml(formatEmailDate(plannedMobilizationDate));
  const safeAppUrl = escapeHtml(appUrl);
  const safeMilestones = milestones.map(item => ({
    label: escapeHtml(item.label),
    description: escapeHtml(item.description)
  }));
  const safeIssues = criticalIssues.map(issue => escapeHtml(issue));
  const milestoneSummary = milestones.map(item => item.label).join(', ');
  const title = `Marco${milestones.length === 1 ? '' : 's'} ${safeMilestones.map(item => item.label).join(', ')} do projeto`;
  const intro = `Olá, ${safeRecipientName}. O projeto ${safeProjectCode} - ${safeProjectName} atingiu um marco do planejamento e precisa de acompanhamento.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Cliente:</strong> ${safeClientName}</div>
        <div><strong>Projeto:</strong> ${safeProjectCode} - ${safeProjectName}</div>
        <div><strong>Etapa atual:</strong> ${safeStageLabel}</div>
        <div><strong>${dateLabel}:</strong> ${safeMobilizationDate}</div>
      </div>
    </div>
    <div style="margin-top:16px">
      <div style="font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#30503a;margin-bottom:8px">Ações deste aviso</div>
      <ul style="font-size:14px;line-height:1.7;margin:0;padding-left:20px">${safeMilestones.map(item => `<li><strong>${item.label}:</strong> ${item.description}</li>`).join('')}</ul>
    </div>
    ${safeIssues.length ? `<div style="margin-top:16px;background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;padding:14px"><strong style="color:#9a3412">Pendências críticas abertas</strong><ul style="font-size:13px;line-height:1.7;margin:8px 0 0;padding-left:20px">${safeIssues.map(issue => `<li>${issue}</li>`).join('')}</ul></div>` : ''}
    ${safeAppUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0"><a href="${safeAppUrl}" style="display:inline-block;background:#30503a;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:700">Abrir gestão do projeto</a></p>` : ''}
  `;
  const footer = 'Aviso automático da Gestão de Projetos Filtrovali para o Líder e o Gestor de Contrato vinculados ao projeto.';

  return {
    subject: `[Filtrovali] ${milestoneSummary} · ${projectCode} - ${projectName}`,
    text: [
      `Olá, ${recipientName || 'responsável'}.`,
      '',
      `O projeto ${projectCode} - ${projectName} atingiu: ${milestoneSummary}.`,
      `Cliente: ${clientName}`,
      `Etapa atual: ${stageLabel}`,
      `${dateLabel}: ${formatEmailDate(plannedMobilizationDate)}`,
      '',
      ...milestones.map(item => `${item.label}: ${item.description}`),
      ...(criticalIssues.length ? ['', 'Pendências críticas:', ...criticalIssues.map(issue => `- ${issue}`)] : []),
      appUrl ? ['', `Abrir projeto: ${appUrl}`] : []
    ].flat().filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildProjectWorkflowResourceConflictEmailTemplate({
  recipientName,
  projectCode,
  projectName,
  clientName,
  stageLabel,
  plannedMobilizationDate,
  conflicts = [],
  appUrl
}) {
  const safeRecipientName = escapeHtml(recipientName || 'responsável');
  const safeProjectCode = escapeHtml(projectCode);
  const safeProjectName = escapeHtml(projectName);
  const safeMobilizationDate = escapeHtml(formatEmailDate(plannedMobilizationDate));
  const safeAppUrl = escapeHtml(appUrl);
  const title = 'Incompatibilidade de recursos com a nova data';
  const intro = `Olá, ${safeRecipientName}. A mobilização do projeto ${safeProjectCode} - ${safeProjectName} foi prevista para ${safeMobilizationDate} e os recursos já definidos deixaram de estar compatíveis com essa data.`;
  const groups = conflicts.map(conflict => `
    <div style="margin-top:12px;background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;padding:14px">
      <strong style="color:#9a3412">${escapeHtml(conflict.title)}</strong>
      <ul style="font-size:14px;line-height:1.7;margin:8px 0 0;padding-left:20px">${conflict.items.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
    </div>`).join('');
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Cliente:</strong> ${escapeHtml(clientName)}</div>
        <div><strong>Projeto:</strong> ${safeProjectCode} - ${safeProjectName}</div>
        <div><strong>Etapa atual:</strong> ${escapeHtml(stageLabel)}</div>
        <div><strong>Mobilização prevista:</strong> ${safeMobilizationDate}</div>
      </div>
    </div>
    ${groups}
    <p style="font-size:14px;line-height:1.7;margin:16px 0 0">Cada incompatibilidade foi registrada como pendência crítica do projeto e precisa ser resolvida antes da mobilização: ajuste a equipe ou os equipamentos, ou revise a data prevista.</p>
    ${safeAppUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0"><a href="${safeAppUrl}" style="display:inline-block;background:#30503a;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:700">Abrir gestão do projeto</a></p>` : ''}
  `;
  const footer = 'Aviso automático da Gestão de Projetos Filtrovali para o Líder e o Gestor de Contrato vinculados ao projeto.';

  return {
    subject: `[Filtrovali] Incompatibilidade de recursos · ${projectCode} - ${projectName}`,
    text: [
      `Olá, ${recipientName || 'responsável'}.`,
      '',
      `A mobilização do projeto ${projectCode} - ${projectName} foi prevista para ${formatEmailDate(plannedMobilizationDate)} e os recursos já definidos deixaram de estar compatíveis com essa data.`,
      `Cliente: ${clientName}`,
      `Etapa atual: ${stageLabel}`,
      ...conflicts.flatMap(conflict => ['', `${conflict.title}:`, ...conflict.items.map(item => `- ${item}`)]),
      '',
      'Cada incompatibilidade foi registrada como pendência crítica e precisa ser resolvida antes da mobilização.',
      appUrl ? ['', `Abrir projeto: ${appUrl}`] : []
    ].flat().filter(value => value !== undefined && value !== null && value !== false).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

function formatEmailDateTime(value, timeZone = 'America/Sao_Paulo') {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', { timeZone, dateStyle: 'short', timeStyle: 'short' }).format(date);
}

// Aviso de avanço de etapa no Kanban da Evolução (Efetivo), enviado a quem se cadastrou para a etapa.
// O bloco de desativação leva a uma página de confirmação: abrir o link (inclusive por varredura de
// antivírus do e-mail) não desativa nada sozinho.
export function buildProjectWorkflowStageAdvanceEmailTemplate({
  recipientName,
  projectCode,
  projectName,
  clientName,
  clientCnpj,
  fromStageLabel,
  toStageLabel,
  remobilization = false,
  cycleNumber = null,
  actorName,
  occurredAt,
  subscribedStageLabels = [],
  appUrl,
  unsubscribeUrl
}) {
  const projectLabel = [projectCode, projectName].filter(Boolean).join(' - ') || 'Projeto';
  const safeProjectLabel = escapeHtml(projectLabel);
  const safeToStage = escapeHtml(toStageLabel);
  const safeAppUrl = escapeHtml(appUrl);
  const safeUnsubscribeUrl = escapeHtml(unsubscribeUrl);
  const greeting = recipientName ? `Olá, ${escapeHtml(recipientName)}.` : 'Olá.';
  const when = formatEmailDateTime(occurredAt);
  const cycleText = remobilization && cycleNumber ? `iniciou o ciclo ${cycleNumber} (remobilização) e ` : '';
  const title = remobilization ? `${safeProjectLabel} foi remobilizado` : `${safeProjectLabel} avançou para ${safeToStage}`;
  const intro = `${greeting} O projeto ${safeProjectLabel} ${escapeHtml(cycleText)}entrou na etapa <strong>${safeToStage}</strong> na Evolução do Efetivo.`;
  const rows = [
    clientName ? ['Cliente', clientName] : null,
    clientCnpj ? ['CNPJ do cliente', clientCnpj] : null,
    ['Projeto', projectLabel],
    fromStageLabel ? ['Etapa anterior', fromStageLabel] : null,
    ['Nova etapa', toStageLabel],
    remobilization && cycleNumber ? ['Ciclo', `${cycleNumber}º ciclo (remobilização)`] : null,
    actorName ? ['Movido por', actorName] : null,
    when ? ['Quando', when] : null
  ].filter(Boolean);
  const stagesText = subscribedStageLabels.join(', ');
  const unsubscribeHtml = safeUnsubscribeUrl ? `
    <div style="margin-top:24px;padding-top:16px;border-top:1px solid #e5e7eb">
      <p style="font-size:12px;line-height:1.6;color:#6b7280;margin:0 0 10px">Você recebe este aviso porque está cadastrado para ser notificado${stagesText ? ` nas etapas: ${escapeHtml(stagesText)}` : ''}.</p>
      <a href="${safeUnsubscribeUrl}" style="display:inline-block;background:#eef4ef;color:#30503a;text-decoration:none;padding:10px 14px;border-radius:8px;font-weight:700;font-size:13px">Desativar estas notificações</a>
    </div>` : '';
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        ${rows.map(([label, value]) => `<div><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</div>`).join('')}
      </div>
    </div>
    ${safeAppUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0"><a href="${safeAppUrl}" style="display:inline-block;background:#30503a;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:700">Abrir na Evolução</a></p>` : ''}
    ${unsubscribeHtml}
  `;
  const footer = 'Aviso automático da Evolução de projetos do Efetivo Filtrovali.';

  return {
    subject: remobilization
      ? `[Filtrovali] ${projectLabel} remobilizado · ${toStageLabel}`
      : `[Filtrovali] ${projectLabel} avançou para ${toStageLabel}`,
    text: [
      recipientName ? `Olá, ${recipientName}.` : 'Olá.',
      '',
      `O projeto ${projectLabel} ${cycleText}entrou na etapa ${toStageLabel} na Evolução do Efetivo.`,
      '',
      ...rows.map(([label, value]) => `${label}: ${value}`),
      appUrl ? ['', `Abrir na Evolução: ${appUrl}`] : [],
      unsubscribeUrl ? [
        '',
        `Você recebe este aviso porque está cadastrado para ser notificado${stagesText ? ` nas etapas: ${stagesText}` : ''}.`,
        `Desativar estas notificações: ${unsubscribeUrl}`
      ] : []
    ].flat().join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildDataSubjectRequestCreatedEmailTemplate({ protocol, typeLabel, requesterName, requesterEmail, identifier, details, appUrl }) {
  const safeProtocol = escapeHtml(protocol);
  const safeTypeLabel = escapeHtml(typeLabel);
  const safeRequesterName = escapeHtml(requesterName);
  const safeRequesterEmail = escapeHtml(requesterEmail);
  const safeIdentifier = escapeHtml(identifier || '---');
  const safeDetails = escapeHtml(details);
  const safeAppUrl = escapeHtml(appUrl);
  const title = 'Nova solicitação LGPD registrada';
  const intro = `Uma nova solicitação de direitos do titular foi registrada com o protocolo ${safeProtocol}.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Protocolo:</strong> ${safeProtocol}</div>
        <div><strong>Tipo:</strong> ${safeTypeLabel}</div>
        <div><strong>Titular:</strong> ${safeRequesterName}</div>
        <div><strong>E-mail:</strong> ${safeRequesterEmail}</div>
        <div><strong>Identificador:</strong> ${safeIdentifier}</div>
      </div>
    </div>
    <div style="margin-top:16px;font-size:14px;line-height:1.7">
      <strong>Detalhes:</strong>
      <p style="margin:8px 0 0;white-space:pre-wrap">${safeDetails}</p>
    </div>
    ${appUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0">Acesse o módulo de privacidade em: <a href="${safeAppUrl}" style="color:#30503a">${safeAppUrl}</a></p>` : ''}
    ${privacyHtmlLine()}
  `;
  const footer = 'Este envio foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] Nova solicitação LGPD - ${protocol}`,
    text: [
      `Nova solicitação LGPD registrada: ${protocol}`,
      '',
      `Tipo: ${typeLabel}`,
      `Titular: ${requesterName}`,
      `E-mail: ${requesterEmail}`,
      `Identificador: ${identifier || '---'}`,
      '',
      'Detalhes:',
      details,
      appUrl ? `Acesso: ${appUrl}` : '',
      privacyTextLine()
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildDataSubjectRequestResponseEmailTemplate({ protocol, typeLabel, requesterName, message, resolved, privacyContact = PRIVACY_CONTACT }) {
  const safeProtocol = escapeHtml(protocol);
  const safeTypeLabel = escapeHtml(typeLabel);
  const safeRequesterName = escapeHtml(requesterName);
  const safeMessage = escapeHtml(message);
  const safePrivacyContact = escapeHtml(privacyContact);
  const statusText = resolved ? 'concluída' : 'em análise';
  const title = `Resposta à solicitação LGPD ${safeProtocol}`;
  const intro = `Olá, ${safeRequesterName}. Enviamos uma resposta sobre a sua solicitação LGPD.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Protocolo:</strong> ${safeProtocol}</div>
        <div><strong>Tipo:</strong> ${safeTypeLabel}</div>
        <div><strong>Status:</strong> ${statusText}</div>
      </div>
    </div>
    <div style="margin-top:16px;font-size:14px;line-height:1.7">
      <strong>Resposta:</strong>
      <p style="margin:8px 0 0;white-space:pre-wrap">${safeMessage}</p>
    </div>
    <p style="font-size:12px;line-height:1.7;margin:16px 0 0;color:#4b5563">Para complementar esta solicitação, responda este e-mail ou entre em contato pelo canal de privacidade: <a href="mailto:${safePrivacyContact}" style="color:#30503a">${safePrivacyContact}</a>.</p>
  `;
  const footer = 'Este envio foi gerado pelo sistema Filtrovali para atendimento de direitos LGPD.';

  return {
    subject: `[Filtrovali] Resposta à solicitação LGPD - ${protocol}`,
    text: [
      `Resposta à solicitação LGPD ${protocol}`,
      '',
      `Tipo: ${typeLabel}`,
      `Status: ${statusText}`,
      '',
      'Resposta:',
      message,
      '',
      `Canal de privacidade: ${privacyContact}`
    ].join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

function reportAccessEmailContent({ accessUrl, canSign, expiresAt }) {
  if (!accessUrl) return { html: '', text: '' };
  const label = canSign ? 'Conferir e assinar RDO' : 'Consultar e baixar RDO';
  const expiresLabel = new Date(expiresAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const validity = `Link individual com validade de 30 dias. Expira em ${expiresLabel} (horário de Brasília).`;
  const safeUrl = escapeHtml(accessUrl);
  return {
    html: `<p style="margin:24px 0 12px"><a href="${safeUrl}" style="display:inline-block;background:#30503a;color:#fff;text-decoration:none;padding:16px 24px;border-radius:10px;font-size:16px;font-weight:700">${label}</a></p>
      <p style="font-size:13px;line-height:1.7">${validity}</p>
      ${canSign ? '' : '<p style="font-size:14px;line-height:1.7">Acesso para consulta e download, sem necessidade de assinatura.</p>'}
      <p style="font-size:12px;line-height:1.7;word-break:break-all">Se preferir, copie e cole no navegador: <a href="${safeUrl}">${safeUrl}</a></p>`,
    text: `${label}: ${accessUrl}\n${validity}${canSign ? '' : '\nAcesso para consulta e download, sem necessidade de assinatura.'}`
  };
}

export function buildReportApprovedEmailTemplate({ projectCode, projectName, clientName, reportType, reportNumber, reportDate, appUrl, accessUrl, canSign, expiresAt }) {
  const access = reportAccessEmailContent({ accessUrl, canSign, expiresAt });
  const title = 'Relatório gerado no sistema Filtrovali';
  const intro = `O relatório ${reportType} ${reportNumber} do projeto ${projectCode} - ${projectName} foi gerado e está disponível no sistema.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Cliente:</strong> ${clientName}</div>
        <div><strong>Projeto:</strong> ${projectCode} - ${projectName}</div>
        <div><strong>Relatório:</strong> ${reportType} ${reportNumber}</div>
        <div><strong>Data:</strong> ${reportDate}</div>
      </div>
    </div>
    ${access.html}
    ${appUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0">Acesse o sistema em: <a href="${appUrl}" style="color:#30503a">${appUrl}</a></p>` : ''}
    ${privacyHtmlLine()}
  `;
  const footer = 'Este envio foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] ${reportType} ${reportNumber} gerado no sistema Filtrovali`,
    text: [
      `O relatório ${reportType} ${reportNumber} foi gerado no sistema Filtrovali.`,
      '',
      `Cliente: ${clientName}`,
      `Projeto: ${projectCode} - ${projectName}`,
      `Data: ${reportDate}`,
      access.text,
      appUrl ? `Acesso: ${appUrl}` : '',
      privacyTextLine()
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildRomaneioCreatedEmailTemplate({
  romaneioType = 'Saída',
  projectCode,
  projectName,
  clientName,
  romaneioDate,
  driverName,
  vehiclePlate,
  itemCount,
  categorySummary,
  appUrl
}) {
  const typeText = romaneioType || 'Saída';
  const typeTextLower = typeText.toLowerCase();
  const title = `Romaneio de ${typeTextLower} gerado`;
  const intro = `O romaneio de ${typeTextLower} do projeto ${projectCode} - ${projectName} foi criado no sistema Filtrovali e segue anexado em PDF.`;
  const categories = Array.isArray(categorySummary) ? categorySummary : [];
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Tipo:</strong> ${typeText}</div>
        <div><strong>Cliente:</strong> ${clientName}</div>
        <div><strong>Projeto:</strong> ${projectCode} - ${projectName}</div>
        <div><strong>Data:</strong> ${romaneioDate}</div>
        <div><strong>Motorista:</strong> ${driverName}</div>
        <div><strong>Placa:</strong> ${vehiclePlate}</div>
        <div><strong>Total de itens:</strong> ${itemCount}</div>
      </div>
    </div>
    ${categories.length ? `
      <div style="margin-top:16px">
        <div style="font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#30503a;margin-bottom:8px">Categorias</div>
        <div style="display:grid;gap:8px">
          ${categories.map(item => `
            <div style="display:flex;justify-content:space-between;gap:12px;background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:10px 12px;font-size:13px">
              <span style="font-weight:600;color:#243d2c">${item.categoryName}</span>
              <span style="color:#6b7280">${item.count} item(ns)</span>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}
    ${appUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0">Acesse o sistema em: <a href="${appUrl}" style="color:#30503a">${appUrl}</a></p>` : ''}
    ${privacyHtmlLine()}
  `;
  const footer = 'Este envio foi gerado automaticamente pelo módulo de Romaneio da Filtrovali.';

  return {
    subject: `[Filtrovali] Romaneio de ${typeText} - ${projectCode} - ${projectName}`,
    text: [
      `O romaneio de ${typeTextLower} do projeto ${projectCode} - ${projectName} foi criado e segue anexado em PDF.`,
      '',
      `Tipo: ${typeText}`,
      `Cliente: ${clientName}`,
      `Projeto: ${projectCode} - ${projectName}`,
      `Data: ${romaneioDate}`,
      `Motorista: ${driverName}`,
      `Placa: ${vehiclePlate}`,
      `Total de itens: ${itemCount}`,
      categories.length ? '' : '',
      ...categories.map(item => `${item.categoryName}: ${item.count} item(ns)`),
      appUrl ? `Acesso: ${appUrl}` : '',
      privacyTextLine()
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildMonthlyAllocationReportEmailTemplate({ monthLabel, summary }) {
  const safeMonth = escapeHtml(monthLabel);
  const counts = summary || {};
  const title = 'Relatório mensal de alocação';
  const intro = `Segue em anexo o relatório mensal de alocação de colaboradores referente a ${safeMonth}.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Competência:</strong> ${safeMonth}</div>
        <div><strong>RDOs considerados:</strong> ${counts.reportCount || 0}</div>
        <div><strong>Colaboradores:</strong> ${counts.collaboratorCount || 0}</div>
        <div><strong>Alocações:</strong> ${counts.allocationCount || 0}</div>
        <div><strong>Projetos:</strong> ${counts.projectCount || 0}</div>
        <div><strong>Dias conferidos:</strong> ${counts.reviewedDayCount || 0}</div>
      </div>
    </div>
  `;
  const footer = 'Este envio foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] Relatório mensal de alocação - ${monthLabel}`,
    text: [
      `Relatório mensal de alocação - ${monthLabel}`,
      '',
      'Segue em anexo o PDF com o resumo dia a dia por colaborador, projeto e CNPJ, incluindo os dias conferidos em Sede, folga e ausências (sem CNPJ).',
      '',
      `RDOs considerados: ${counts.reportCount || 0}`,
      `Colaboradores: ${counts.collaboratorCount || 0}`,
      `Alocações: ${counts.allocationCount || 0}`,
      `Projetos: ${counts.projectCount || 0}`,
      `Dias conferidos: ${counts.reviewedDayCount || 0}`
    ].join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildTwoFactorCodeEmailTemplate({ userName, code, purpose = 'LOGIN', expiresLabel }) {
  const enabling = purpose === 'ENABLE';
  const title = enabling ? 'Ativar verificação em duas etapas' : 'Código de acesso';
  const intro = enabling
    ? `Use o código abaixo para ativar a verificação em duas etapas na conta ${escapeHtml(userName)}.`
    : `Use o código abaixo para concluir o acesso à conta ${escapeHtml(userName)}.`;
  const safeCode = escapeHtml(String(code));
  const body = `
    <p style="font-size:30px;letter-spacing:8px;font-weight:700;margin:8px 0 16px;font-family:monospace">${safeCode}</p>
    <p style="font-size:13px;line-height:1.7;margin:0">Não compartilhe este código. A Filtrovali nunca pede o código por telefone ou mensagem.</p>
  `;
  const footer = `O código expira em ${escapeHtml(expiresLabel)}. Se você não tentou entrar, troque sua senha e avise o administrador.`;
  return {
    subject: enabling ? '[Filtrovali] Código para ativar a verificação em duas etapas' : `[Filtrovali] Código de acesso: ${code}`,
    text: [
      enabling
        ? `Use o código ${code} para ativar a verificação em duas etapas na conta ${userName}.`
        : `Use o código ${code} para concluir o acesso à conta ${userName}.`,
      '',
      `O código expira em ${expiresLabel}.`,
      'Não compartilhe este código. Se você não tentou entrar, troque sua senha e avise o administrador.'
    ].join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildPasswordResetEmailTemplate({ userName, resetUrl, expiresLabel }) {
  const title = 'Recuperação de senha';
  const intro = `Recebemos uma solicitação para redefinir a senha da conta ${userName}.`;
  const body = `
    <p style="font-size:14px;line-height:1.7;margin:0 0 16px">Use o link abaixo para cadastrar uma nova senha:</p>
    <p style="margin:0 0 16px"><a href="${resetUrl}" style="display:inline-block;background:#30503a;color:#fff;text-decoration:none;padding:12px 16px;border-radius:10px;font-weight:700">Redefinir senha</a></p>
    <p style="font-size:13px;line-height:1.7;margin:0 0 8px">Se preferir, copie e cole este link no navegador:</p>
    <p style="font-size:12px;line-height:1.7;word-break:break-all;margin:0">${resetUrl}</p>
  `;
  const footer = `Este link expira em ${expiresLabel}. Se você não solicitou esta alteração, ignore este e-mail.`;

  return {
    subject: '[Filtrovali] Recuperação de senha',
    text: [
      `Recebemos uma solicitação para redefinir a senha da conta ${userName}.`,
      '',
      `Use este link para redefinir a senha: ${resetUrl}`,
      '',
      `Este link expira em ${expiresLabel}.`,
      'Se você não solicitou esta alteração, ignore este e-mail.'
    ].join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildEmailChangeConfirmationTemplate({ userName, email, confirmUrl, expiresLabel }) {
  const title = 'Confirmação de troca de e-mail';
  const intro = `Recebemos uma solicitação para vincular este e-mail à conta ${userName}.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Novo e-mail:</strong> ${email}</div>
      </div>
    </div>
    <p style="font-size:14px;line-height:1.7;margin:16px 0">Use o link abaixo para confirmar a alteração:</p>
    <p style="margin:0 0 16px"><a href="${confirmUrl}" style="display:inline-block;background:#30503a;color:#fff;text-decoration:none;padding:12px 16px;border-radius:10px;font-weight:700">Confirmar e-mail</a></p>
    <p style="font-size:13px;line-height:1.7;margin:0 0 8px">Se preferir, copie e cole este link no navegador:</p>
    <p style="font-size:12px;line-height:1.7;word-break:break-all;margin:0">${confirmUrl}</p>
  `;
  const footer = `Este link expira em ${expiresLabel}. Se você não solicitou esta alteração, ignore este e-mail.`;

  return {
    subject: '[Filtrovali] Confirme seu novo e-mail',
    text: [
      `Recebemos uma solicitação para vincular ${email} à conta ${userName}.`,
      '',
      `Confirme a alteração neste link: ${confirmUrl}`,
      '',
      `Este link expira em ${expiresLabel}.`,
      'Se você não solicitou esta alteração, ignore este e-mail.'
    ].join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildClientWelcomeEmailTemplate({
  clientName,
  username,
  setupUrl,
  expiresLabel,
  projectCode,
  projectName
}) {
  const title = 'Acesso do cliente liberado';
  const intro = `A conta do cliente ${clientName} foi criada no sistema Filtrovali.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Projeto inicial:</strong> ${projectCode} - ${projectName}</div>
        <div><strong>Usuário:</strong> ${username}</div>
      </div>
    </div>
    <p style="font-size:14px;line-height:1.7;margin:16px 0">Crie sua senha pessoal para acessar o sistema:</p>
    <p style="margin:0 0 16px"><a href="${setupUrl}" style="display:inline-block;background:#30503a;color:#fff;text-decoration:none;padding:12px 16px;border-radius:10px;font-weight:700">Criar minha senha</a></p>
    <p style="font-size:13px;line-height:1.7;margin:0 0 8px">Se preferir, copie e cole este link no navegador:</p>
    <p style="font-size:12px;line-height:1.7;word-break:break-all;margin:0">${setupUrl}</p>
    ${privacyHtmlLine()}
  `;
  const footer = `Este link é de uso único e expira em ${expiresLabel}.`;

  return {
    subject: '[Filtrovali] Seu acesso foi criado',
    text: [
      `A conta do cliente ${clientName} foi criada no sistema Filtrovali.`,
      '',
      `Projeto inicial: ${projectCode} - ${projectName}`,
      `Usuário: ${username}`,
      '',
      `Crie sua senha neste link: ${setupUrl}`,
      `Este link é de uso único e expira em ${expiresLabel}.`,
      privacyTextLine()
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildInternalUserWelcomeEmailTemplate({
  userName,
  username,
  setupUrl,
  expiresLabel,
  roleLabel
}) {
  const title = 'Acesso ao sistema liberado';
  const intro = `A conta de ${roleLabel} ${userName} foi criada no sistema Filtrovali.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Perfil:</strong> ${roleLabel}</div>
        <div><strong>Usuário:</strong> ${username}</div>
      </div>
    </div>
    <p style="font-size:14px;line-height:1.7;margin:16px 0">Crie sua senha pessoal para acessar o sistema:</p>
    <p style="margin:0 0 16px"><a href="${setupUrl}" style="display:inline-block;background:#30503a;color:#fff;text-decoration:none;padding:12px 16px;border-radius:10px;font-weight:700">Criar minha senha</a></p>
    <p style="font-size:13px;line-height:1.7;margin:0 0 8px">Se preferir, copie e cole este link no navegador:</p>
    <p style="font-size:12px;line-height:1.7;word-break:break-all;margin:0">${setupUrl}</p>
    ${privacyHtmlLine()}
  `;
  const footer = `Este link é de uso único e expira em ${expiresLabel}.`;

  return {
    subject: '[Filtrovali] Seu acesso foi criado',
    text: [
      `A conta de ${roleLabel} ${userName} foi criada no sistema Filtrovali.`,
      '',
      `Perfil: ${roleLabel}`,
      `Usuário: ${username}`,
      '',
      `Crie sua senha neste link: ${setupUrl}`,
      `Este link é de uso único e expira em ${expiresLabel}.`,
      privacyTextLine()
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildClientProjectLinkedEmailTemplate({ clientName, appUrl, projectCode, projectName, contractCode }) {
  const title = 'Novo projeto vinculado à sua conta';
  const intro = `Um novo projeto foi vinculado à conta do cliente ${clientName} no sistema Filtrovali.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Projeto:</strong> ${projectCode} - ${projectName}</div>
        <div><strong>Proposta:</strong> ${contractCode || '---'}</div>
      </div>
    </div>
    ${appUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0">Acesse o sistema em: <a href="${appUrl}" style="color:#30503a">${appUrl}</a></p>` : ''}
    ${privacyHtmlLine()}
  `;
  const footer = 'Este envio foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: '[Filtrovali] Novo projeto vinculado',
    text: [
      `Um novo projeto foi vinculado à conta do cliente ${clientName}.`,
      '',
      `Projeto: ${projectCode} - ${projectName}`,
      `Proposta: ${contractCode || '---'}`,
      appUrl ? `Acesso: ${appUrl}` : '',
      privacyTextLine()
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildClientAccessReminderEmailTemplate({ clientName, cnpj, newPassword, appUrl, projectCount }) {
  const title = 'Acesso do cliente';
  const intro = `Segue o acesso atualizado da conta do cliente ${clientName} no sistema Filtrovali.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Usuário:</strong> ${cnpj}</div>
        <div><strong>Senha:</strong> ${newPassword}</div>
        <div><strong>Projetos vinculados:</strong> ${projectCount}</div>
      </div>
    </div>
    <p style="font-size:14px;line-height:1.7;margin:16px 0 0">Após o primeiro acesso, recomendamos alterar a senha pela opção "Esqueci minha senha" na tela de login.</p>
    ${appUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0">Acesse o sistema em: <a href="${appUrl}" style="color:#30503a">${appUrl}</a></p>` : ''}
    ${privacyHtmlLine()}
  `;
  const footer = 'Este envio foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: '[Filtrovali] Seus dados de acesso',
    text: [
      `Segue o acesso atualizado da conta do cliente ${clientName}.`,
      '',
      `Usuário: ${cnpj}`,
      `Senha: ${newPassword}`,
      `Projetos vinculados: ${projectCount}`,
      'Após o primeiro acesso, recomendamos alterar a senha.',
      appUrl ? `Acesso: ${appUrl}` : '',
      privacyTextLine()
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildReportReapprovedEmailTemplate({ projectCode, projectName, clientName, reportType, reportNumber, reportDate, appUrl, accessUrl, canSign, expiresAt }) {
  const access = reportAccessEmailContent({ accessUrl, canSign, expiresAt });
  const title = 'Relatório revisado e disponível para nova avaliação';
  const intro = `O relatório ${reportType} ${reportNumber} do projeto ${projectCode} - ${projectName}, que havia sido reprovado anteriormente, foi revisado pelo gestor e está disponível para sua avaliação.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Cliente:</strong> ${clientName}</div>
        <div><strong>Projeto:</strong> ${projectCode} - ${projectName}</div>
        <div><strong>Relatório:</strong> ${reportType} ${reportNumber}</div>
        <div><strong>Data:</strong> ${reportDate}</div>
      </div>
    </div>
    ${access.html}
    ${appUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0">Acesse o sistema para avaliar: <a href="${appUrl}" style="color:#30503a">${appUrl}</a></p>` : ''}
    ${privacyHtmlLine()}
  `;
  const footer = 'Este envio foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] ${reportType} ${reportNumber} revisado — disponível para nova avaliação`,
    text: [
      `O relatório ${reportType} ${reportNumber} foi revisado e está disponível para nova avaliação.`,
      '',
      `Cliente: ${clientName}`,
      `Projeto: ${projectCode} - ${projectName}`,
      `Data: ${reportDate}`,
      access.text,
      appUrl ? `Acesso: ${appUrl}` : ''
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildReportRejectedByClientEmailTemplate({ projectCode, projectName, clientName, reportType, reportNumber, reportDate, comment, appUrl }) {
  const title = 'Relatório reprovado pelo cliente';
  const reviewer = clientName || 'Cliente';
  const intro = `O relatório ${reportType} ${reportNumber} do projeto ${projectCode} - ${projectName} foi reprovado por ${reviewer} e precisa ser revisado.`;
  const safeProjectCode = escapeHtml(projectCode);
  const safeProjectName = escapeHtml(projectName);
  const safeReviewer = escapeHtml(reviewer);
  const safeReportType = escapeHtml(reportType);
  const safeReportNumber = escapeHtml(reportNumber);
  const safeReportDate = escapeHtml(reportDate);
  const safeComment = escapeHtml(comment);
  const safeAppUrl = escapeHtml(appUrl);
  const safeIntro = `O relatório ${safeReportType} ${safeReportNumber} do projeto ${safeProjectCode} - ${safeProjectName} foi reprovado por ${safeReviewer} e precisa ser revisado.`;
  const body = `
    <div style="background:#fff8f8;border:1px solid #f5c6c6;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Cliente que reprovou:</strong> ${safeReviewer}</div>
        <div><strong>Projeto:</strong> ${safeProjectCode} - ${safeProjectName}</div>
        <div><strong>Relatório:</strong> ${safeReportType} ${safeReportNumber}</div>
        <div><strong>Data:</strong> ${safeReportDate}</div>
        ${comment ? `<div style="margin-top:12px"><strong>Justificativa do cliente:</strong><br><span style="white-space:pre-wrap">${safeComment}</span></div>` : ''}
      </div>
    </div>
    ${appUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0">Acesse o sistema para revisar: <a href="${safeAppUrl}" style="color:#30503a">${safeAppUrl}</a></p>` : ''}
  `;
  const footer = 'Este envio foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] ${reportType} ${reportNumber} reprovado pelo cliente`,
    text: [
      `O relatório ${reportType} ${reportNumber} foi reprovado por ${reviewer}.`,
      '',
      `Cliente que reprovou: ${reviewer}`,
      `Projeto: ${projectCode} - ${projectName}`,
      `Data: ${reportDate}`,
      comment ? `Justificativa: ${comment}` : '',
      appUrl ? `Acesso: ${appUrl}` : ''
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro: safeIntro, body, footer })
  };
}

export function buildReportSignatureReceivedEmailTemplate({
  projectCode,
  projectName,
  reportType,
  reportNumber,
  reportDate,
  signerName,
  signerEmail,
  signedCount,
  requiredCount,
  appUrl
}) {
  const title = 'Assinatura recebida';
  const progress = `${signedCount}/${requiredCount}`;
  const intro = `Uma assinatura foi registrada para o relatório ${reportType} ${reportNumber} do projeto ${projectCode} - ${projectName}.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Projeto:</strong> ${projectCode} - ${projectName}</div>
        <div><strong>Relatório:</strong> ${reportType} ${reportNumber}</div>
        <div><strong>Data:</strong> ${reportDate}</div>
        <div><strong>Signatário:</strong> ${signerName} (${signerEmail})</div>
        <div><strong>Progresso:</strong> ${progress} assinaturas obrigatórias</div>
      </div>
    </div>
    ${appUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0">Acesse o sistema para acompanhar: <a href="${appUrl}" style="color:#30503a">${appUrl}</a></p>` : ''}
  `;
  const footer = 'Este envio foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] ${reportType} ${reportNumber} recebeu uma assinatura`,
    text: [
      `Uma assinatura foi registrada para o relatório ${reportType} ${reportNumber}.`,
      '',
      `Projeto: ${projectCode} - ${projectName}`,
      `Data: ${reportDate}`,
      `Signatário: ${signerName} (${signerEmail})`,
      `Progresso: ${progress} assinaturas obrigatórias`,
      appUrl ? `Acesso: ${appUrl}` : '',
      privacyTextLine()
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildReportSignatureDigestEmailTemplate({ projectCode, projectName, reports, appUrl }) {
  const title = 'Assinaturas de relatórios';
  const project = `${projectCode} - ${projectName}`;
  const intro = `Foram registradas assinaturas em ${reports.length} relatórios do projeto ${project}.`;
  const lines = reports.map(report => [
    `${report.reportType} ${report.reportNumber} · ${report.reportDate}`,
    report.completed ? 'Todas as assinaturas obrigatórias concluídas' : `${report.signedCount}/${report.requiredCount} assinaturas obrigatórias`,
    `Signatário: ${report.signerName} (${report.signerEmail})`,
    report.finalDocumentHash ? `Hash PDF final: ${report.finalDocumentHash}` : ''
  ].filter(Boolean));
  return {
    subject: `[Filtrovali] Assinaturas em ${reports.length} relatórios - ${projectCode}`,
    text: [intro, ...lines.map(line => line.join(' — ')), appUrl ? `Acesso: ${appUrl}` : '', privacyTextLine()].filter(Boolean).join('\n'),
    html: wrapEmailHtml({
      title, intro: escapeHtml(intro),
      body: `<ul>${lines.map(line => `<li style="margin-bottom:16px">${line.map(escapeHtml).join('<br>')}</li>`).join('')}</ul>
        ${appUrl ? `<p><a href="${escapeHtml(appUrl)}">Acompanhar relatórios no sistema</a></p>` : ''}`,
      footer: 'Este envio foi gerado automaticamente pelo sistema Filtrovali.'
    })
  };
}

export function buildReportSignatureRequestEmailTemplate({
  projectCode,
  projectName,
  reportType,
  reportNumber,
  reportDate,
  signerName,
  signUrl,
  expiresLabel
}) {
  const title = 'Assinatura eletrônica disponível';
  const intro = `O relatório ${reportType} ${reportNumber} do projeto ${projectCode} - ${projectName} está disponível para assinatura eletrônica.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Signatário:</strong> ${signerName}</div>
        <div><strong>Projeto:</strong> ${projectCode} - ${projectName}</div>
        <div><strong>Relatório:</strong> ${reportType} ${reportNumber}</div>
        <div><strong>Data:</strong> ${reportDate}</div>
        <div><strong>Prazo:</strong> ${expiresLabel}</div>
      </div>
    </div>
    <p style="margin:16px 0"><a href="${signUrl}" style="display:inline-block;background:#30503a;color:#fff;text-decoration:none;padding:12px 16px;border-radius:10px;font-weight:700">Assinar relatório</a></p>
    <p style="font-size:13px;line-height:1.7;margin:0 0 8px">Se preferir, copie e cole este link no navegador:</p>
    <p style="font-size:12px;line-height:1.7;word-break:break-all;margin:0">${signUrl}</p>
    ${privacyHtmlLine()}
  `;
  const footer = 'Este link é individual e foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] Assinatura disponível - ${reportType} ${reportNumber}`,
    text: [
      `Olá, ${signerName}.`,
      '',
      `O relatório ${reportType} ${reportNumber} está disponível para assinatura eletrônica.`,
      '',
      `Projeto: ${projectCode} - ${projectName}`,
      `Data: ${reportDate}`,
      `Prazo: ${expiresLabel}`,
      '',
      `Assinar relatório: ${signUrl}`,
      '',
      privacyTextLine()
    ].join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildStandaloneSignatureRequestEmailTemplate({
  documentTitle,
  documentTitles,
  requesterNameSnapshot,
  signerName,
  signUrl,
  expiresLabel
}) {
  if (documentTitles?.length > 1) {
    const titles = documentTitles.map(value => escapeHtml(value));
    const title = 'Documentos disponíveis para assinatura';
    const intro = `${escapeHtml(requesterNameSnapshot || 'O solicitante')} solicitou sua assinatura em ${titles.length} documentos.`;
    const body = `<p>Olá, ${escapeHtml(signerName || 'Assinante')}.</p><ul>${titles.map(value => `<li>${value}</li>`).join('')}</ul><p>Confira todos os documentos e confirme sua assinatura uma única vez. Os PDFs assinados ficam separados.</p><p>Prazo: ${escapeHtml(expiresLabel || 'consulte o convite')}</p><p><a href="${escapeHtml(signUrl)}">Conferir e assinar documentos</a></p>${privacyHtmlLine()}`;
    return { subject: `[Filtrovali] Assinatura de ${titles.length} documentos`, text: [
      `Olá, ${signerName || 'Assinante'}.`, `${requesterNameSnapshot || 'O solicitante'} pediu sua assinatura nos documentos:`,
      ...documentTitles.map(value => `- ${value}`), 'Uma única confirmação assina todos estes documentos. Os PDFs finais ficam separados.',
      `Prazo: ${expiresLabel || 'consulte o convite'}`, `Conferir e assinar: ${signUrl}`, privacyTextLine()
    ].join('\n'), html: wrapEmailHtml({ title, intro, body, footer: 'Este link é individual e reúne somente os documentos atribuídos a você.' }) };
  }
  const safeTitle = escapeHtml(documentTitle || 'Documento');
  const safeRequester = escapeHtml(requesterNameSnapshot || 'Solicitante');
  const safeSigner = escapeHtml(signerName || 'Assinante');
  const safeUrl = escapeHtml(signUrl);
  const safeExpires = escapeHtml(expiresLabel || 'prazo informado no convite');
  const title = 'Documento disponível para assinatura';
  const intro = `${safeRequester} solicitou sua assinatura eletrônica no documento ${safeTitle}.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Assinante:</strong> ${safeSigner}</div>
        <div><strong>Documento:</strong> ${safeTitle}</div>
        <div><strong>Solicitante:</strong> ${safeRequester}</div>
        <div><strong>Prazo:</strong> ${safeExpires}</div>
      </div>
    </div>
    <p style="margin:16px 0"><a href="${safeUrl}" style="display:inline-block;background:#30503a;color:#fff;text-decoration:none;padding:12px 16px;border-radius:10px;font-weight:700">Assinar documento</a></p>
    <p style="font-size:13px;line-height:1.7;margin:0 0 8px">Este link é individual. Se preferir, copie e cole no navegador:</p>
    <p style="font-size:12px;line-height:1.7;word-break:break-all;margin:0">${safeUrl}</p>
    ${privacyHtmlLine()}
  `;
  return {
    subject: `[Filtrovali] Assinatura disponível - ${documentTitle || 'Documento'}`,
    text: [
      `Olá, ${signerName || 'Assinante'}.`,
      '',
      `${requesterNameSnapshot || 'O solicitante'} pediu sua assinatura no documento ${documentTitle || 'Documento'}.`,
      `Prazo: ${expiresLabel || 'consulte o convite'}`,
      '',
      `Assinar documento: ${signUrl}`,
      '',
      privacyTextLine()
    ].join('\n'),
    html: wrapEmailHtml({
      title,
      intro,
      body,
      footer: 'Este link é individual e foi gerado automaticamente pelo sistema Filtrovali.'
    })
  };
}

export function buildStandaloneSignatureCompletedEmailTemplate({
  documentTitle,
  signerNames,
  finalDocumentHash,
  appUrl
}) {
  const safeTitle = escapeHtml(documentTitle || 'Documento');
  const names = Array.isArray(signerNames) ? signerNames.filter(Boolean) : [];
  const safeNames = names.map(escapeHtml);
  const safeHash = escapeHtml(finalDocumentHash || '—');
  const safeAppUrl = escapeHtml(appUrl || '');
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Documento:</strong> ${safeTitle}</div>
        <div><strong>Assinantes:</strong> ${safeNames.join(', ') || '—'}</div>
        <div style="word-break:break-all"><strong>Hash final:</strong> ${safeHash}</div>
      </div>
    </div>
    ${safeAppUrl ? `<p style="margin:16px 0"><a href="${safeAppUrl}/assinaturas" style="color:#30503a;font-weight:700">Abrir Assinaturas</a></p>` : ''}
  `;
  return {
    subject: `[Filtrovali] Documento concluído - ${documentTitle || 'Documento'}`,
    text: [
      `O documento ${documentTitle || 'Documento'} recebeu todas as assinaturas.`,
      `Assinantes: ${names.join(', ') || '—'}`,
      `Hash final: ${finalDocumentHash || '—'}`,
      appUrl ? `Acesso: ${String(appUrl).replace(/\/+$/, '')}/assinaturas` : '',
      privacyTextLine()
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({
      title: 'Documento concluído',
      intro: `O documento ${safeTitle} recebeu todas as assinaturas.`,
      body,
      footer: 'Este aviso foi gerado automaticamente pelo sistema Filtrovali.'
    })
  };
}

export function buildReportSignatureReminderEmailTemplate({
  projectCode,
  projectName,
  reportType,
  reportNumber,
  reportDate,
  signerName,
  signUrl,
  expiresLabel
}) {
  const title = 'Lembrete de assinatura eletrônica';
  const intro = `O relatório ${reportType} ${reportNumber} do projeto ${projectCode} - ${projectName} ainda está pendente de assinatura.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Signatário:</strong> ${signerName}</div>
        <div><strong>Projeto:</strong> ${projectCode} - ${projectName}</div>
        <div><strong>Relatório:</strong> ${reportType} ${reportNumber}</div>
        <div><strong>Data:</strong> ${reportDate}</div>
        <div><strong>Link válido por:</strong> ${expiresLabel}</div>
      </div>
    </div>
    <p style="margin:16px 0"><a href="${signUrl}" style="display:inline-block;background:#30503a;color:#fff;text-decoration:none;padding:12px 16px;border-radius:10px;font-weight:700">Assinar relatório</a></p>
    <p style="font-size:13px;line-height:1.7;margin:0 0 8px">Se preferir, copie e cole este link no navegador:</p>
    <p style="font-size:12px;line-height:1.7;word-break:break-all;margin:0">${signUrl}</p>
    ${privacyHtmlLine()}
  `;
  const footer = 'Este lembrete foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] Lembrete de assinatura - ${reportType} ${reportNumber}`,
    text: [
      `Olá, ${signerName}.`,
      '',
      `O relatório ${reportType} ${reportNumber} ainda está pendente de assinatura eletrônica.`,
      '',
      `Projeto: ${projectCode} - ${projectName}`,
      `Data: ${reportDate}`,
      `Link válido por: ${expiresLabel}`,
      '',
      `Assinar relatório: ${signUrl}`,
      '',
      privacyTextLine()
    ].join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildCalibrationReminderEmailTemplate({
  category,
  milestoneLabel,
  introLabel,
  equipments
}) {
  const safeCategory = escapeHtml(category || 'Equipamentos');
  const safeMilestoneLabel = escapeHtml(milestoneLabel || 'calibração');
  const safeIntroLabel = escapeHtml(introLabel || 'Verifique os equipamentos abaixo.');
  const safeEquipments = Array.isArray(equipments) ? equipments : [];
  const rows = safeEquipments.map(equipment => `
    <tr>
      <td style="padding:8px;border-bottom:1px solid #e5e7eb">${escapeHtml(equipment.code || '---')}</td>
      <td style="padding:8px;border-bottom:1px solid #e5e7eb">${escapeHtml(equipment.serialNumber || '---')}</td>
      <td style="padding:8px;border-bottom:1px solid #e5e7eb">${escapeHtml(formatEmailDate(equipment.expiresAt) || '---')}</td>
    </tr>
  `).join('');
  const title = `Calibração de ${safeCategory}`;
  const intro = safeIntroLabel;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Categoria:</strong> ${safeCategory}</div>
        <div><strong>Situação:</strong> ${safeMilestoneLabel}</div>
        <div><strong>Equipamentos:</strong> ${safeEquipments.length}</div>
      </div>
    </div>
    <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:13px">
      <thead>
        <tr>
          <th style="text-align:left;padding:8px;background:#eef4ef;color:#30503a">Código</th>
          <th style="text-align:left;padding:8px;background:#eef4ef;color:#30503a">Serial</th>
          <th style="text-align:left;padding:8px;background:#eef4ef;color:#30503a">Vencimento</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    ${privacyHtmlLine()}
  `;
  const footer = 'Este lembrete foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] Calibração ${milestoneLabel || ''} - ${category || 'Equipamentos'}`,
    text: [
      introLabel || 'Verifique os equipamentos abaixo.',
      '',
      `Categoria: ${category || 'Equipamentos'}`,
      `Situação: ${milestoneLabel || 'calibração'}`,
      `Equipamentos: ${safeEquipments.length}`,
      '',
      ...safeEquipments.map(equipment => [
        `Código: ${equipment.code || '---'}`,
        equipment.serialNumber ? `Serial: ${equipment.serialNumber}` : '',
        `Vencimento: ${formatEmailDate(equipment.expiresAt) || '---'}`
      ].filter(Boolean).join(' | ')),
      '',
      privacyTextLine()
    ].join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildEquipmentCreatedEmailTemplate({ equipment }) {
  const details = [
    ['Código', equipment?.code || '---'],
    ['Nome', equipment?.name || '---'],
    ['Categoria', equipment?.category?.name || 'Equipamentos']
  ];
  return {
    subject: `[Filtrovali] Novo equipamento cadastrado - ${equipment?.code || ''}`.trim(),
    text: [
      'Um novo equipamento foi cadastrado no sistema.', '',
      ...details.map(([label, value]) => `${label}: ${value}`), '', privacyTextLine()
    ].join('\n'),
    html: wrapEmailHtml({
      title: 'Novo equipamento cadastrado',
      intro: 'Um novo equipamento foi cadastrado no sistema.',
      body: `${details.map(([label, value]) => `<p><strong>${label}:</strong> ${escapeHtml(value)}</p>`).join('')}${privacyHtmlLine()}`,
      footer: 'Esta notificação foi gerada automaticamente pelo sistema Filtrovali.'
    })
  };
}

export function buildCalibrationUpdatedEmailTemplate({
  category,
  equipment,
  previousExpiresAt
}) {
  const safeCategory = escapeHtml(category || 'Equipamentos');
  const safeCode = escapeHtml(equipment?.code || '---');
  const safeSerial = escapeHtml(equipment?.serialNumber || '---');
  const expiresAt = formatEmailDate(equipment?.expiresAt) || '---';
  const calibratedAt = formatEmailDate(equipment?.calibratedAt) || '---';
  const previousExpiration = previousExpiresAt ? formatEmailDate(previousExpiresAt) : '';
  const title = `Equipamento calibrado - ${safeCategory}`;
  const intro = `O equipamento ${safeCode} teve a calibração atualizada no sistema.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Categoria:</strong> ${safeCategory}</div>
        <div><strong>Código:</strong> ${safeCode}</div>
        <div><strong>Serial:</strong> ${safeSerial}</div>
        <div><strong>Calibrado em:</strong> ${escapeHtml(calibratedAt)}</div>
        <div><strong>Nova validade:</strong> ${escapeHtml(expiresAt)}</div>
        ${previousExpiration ? `<div><strong>Validade anterior:</strong> ${escapeHtml(previousExpiration)}</div>` : ''}
      </div>
    </div>
    ${privacyHtmlLine()}
  `;
  const footer = 'Esta notificação foi gerada automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] Equipamento calibrado - ${category || 'Equipamentos'} ${equipment?.code || ''}`.trim(),
    text: [
      `O equipamento ${equipment?.code || '---'} teve a calibração atualizada no sistema.`,
      '',
      `Categoria: ${category || 'Equipamentos'}`,
      `Código: ${equipment?.code || '---'}`,
      equipment?.serialNumber ? `Serial: ${equipment.serialNumber}` : '',
      `Calibrado em: ${calibratedAt}`,
      `Nova validade: ${expiresAt}`,
      previousExpiration ? `Validade anterior: ${previousExpiration}` : '',
      '',
      privacyTextLine()
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildBatchReportSignatureReminderEmailTemplate({
  projectCode,
  projectName,
  signerName,
  reports,
  signUrl,
  expiresLabel
}) {
  const safeReports = Array.isArray(reports) ? reports : [];
  const title = 'Lembrete de assinaturas eletrônicas';
  const intro = `Existem ${safeReports.length} RDOs do projeto ${projectCode} - ${projectName} pendentes de assinatura.`;
  const reportRows = safeReports.map(report => `
    <tr>
      <td style="padding:8px;border-bottom:1px solid #e5e7eb">${report.reportType || 'RDO'} ${report.reportNumber || '---'}</td>
      <td style="padding:8px;border-bottom:1px solid #e5e7eb">${report.reportDate || '---'}</td>
    </tr>
  `).join('');
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Signatário:</strong> ${signerName}</div>
        <div><strong>Projeto:</strong> ${projectCode} - ${projectName}</div>
        <div><strong>RDOs pendentes:</strong> ${safeReports.length}</div>
        <div><strong>Link válido por:</strong> ${expiresLabel}</div>
      </div>
    </div>
    <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:13px">
      <thead>
        <tr>
          <th style="text-align:left;padding:8px;background:#eef4ef;color:#30503a">Relatório</th>
          <th style="text-align:left;padding:8px;background:#eef4ef;color:#30503a">Data</th>
        </tr>
      </thead>
      <tbody>${reportRows}</tbody>
    </table>
    <p style="margin:16px 0"><a href="${signUrl}" style="display:inline-block;background:#30503a;color:#fff;text-decoration:none;padding:12px 16px;border-radius:10px;font-weight:700">Assinar RDOs pendentes</a></p>
    <p style="font-size:13px;line-height:1.7;margin:0 0 8px">Se preferir, copie e cole este link no navegador:</p>
    <p style="font-size:12px;line-height:1.7;word-break:break-all;margin:0">${signUrl}</p>
    ${privacyHtmlLine()}
  `;
  const footer = 'Este lembrete foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] Lembrete de assinatura - ${safeReports.length} RDOs pendentes`,
    text: [
      `Olá, ${signerName}.`,
      '',
      `${safeReports.length} RDOs do projeto ${projectCode} - ${projectName} ainda estão pendentes de assinatura eletrônica.`,
      '',
      ...safeReports.map(report => `- ${report.reportType || 'RDO'} ${report.reportNumber || '---'} - ${report.reportDate || '---'}`),
      '',
      `Link válido por: ${expiresLabel}`,
      `Assinar RDOs pendentes: ${signUrl}`,
      '',
      privacyTextLine()
    ].join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildSignedReportCopiesEmailTemplate({ signerName, project, reports, pendingSignatures }) {
  const labels = reports.map(report => `${report.reportType} ${report.sequenceNumber || ''} · ${formatEmailDate(report.reportDate)}`);
  const title = reports.length === 1 ? 'Seu relatório assinado' : 'Seus relatórios assinados';
  const intro = `Olá, ${escapeHtml(signerName)}. Sua assinatura foi registrada nos relatórios abaixo.`;
  const attachmentText = reports.length === 1 ? 'O PDF assinado está anexo a este e-mail.' : 'Os PDFs assinados estão no arquivo ZIP anexo a este e-mail.';
  const pendingText = pendingSignatures ? 'Alguns relatórios ainda aguardam outros signatários. Os PDFs anexos incluem as assinaturas registradas até este momento.' : '';
  return {
    subject: `[Filtrovali] ${reports.length === 1 ? 'Relatório assinado' : `${reports.length} relatórios assinados`} - ${project?.code || 'Projeto'}`,
    text: [
      `Olá, ${signerName}. Sua assinatura foi registrada.`,
      `Projeto: ${project?.code || ''} - ${project?.name || ''}`,
      ...labels, attachmentText, pendingText, privacyTextLine()
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({
      title, intro,
      body: `<p>Projeto: ${escapeHtml(project?.code)} - ${escapeHtml(project?.name)}</p><ul>${labels.map(label => `<li>${escapeHtml(label)}</li>`).join('')}</ul><p>${attachmentText}</p>${pendingText ? `<p>${pendingText}</p>` : ''}`,
      footer: 'Guarde estes documentos para sua consulta.'
    })
  };
}

export function buildReportSignatureCompletedEmailTemplate({
  projectCode,
  projectName,
  reportType,
  reportNumber,
  reportDate,
  signerName,
  signerEmail,
  finalDocumentHash,
  appUrl
}) {
  const title = 'Relatório assinado';
  const intro = `Todas as assinaturas obrigatórias do relatório ${reportType} ${reportNumber} foram concluídas.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Projeto:</strong> ${projectCode} - ${projectName}</div>
        <div><strong>Relatório:</strong> ${reportType} ${reportNumber}</div>
        <div><strong>Data:</strong> ${reportDate}</div>
        <div><strong>Último signatário:</strong> ${signerName} (${signerEmail})</div>
        ${finalDocumentHash ? `<div><strong>Hash PDF final:</strong> <span style="word-break:break-all">${finalDocumentHash}</span></div>` : ''}
      </div>
    </div>
    ${appUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0">Acesse o sistema para baixar o PDF assinado: <a href="${appUrl}" style="color:#30503a">${appUrl}</a></p>` : ''}
  `;
  const footer = 'Este envio foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] ${reportType} ${reportNumber} assinado`,
    text: [
      `Todas as assinaturas obrigatórias do relatório ${reportType} ${reportNumber} foram concluídas.`,
      '',
      `Projeto: ${projectCode} - ${projectName}`,
      `Data: ${reportDate}`,
      `Último signatário: ${signerName} (${signerEmail})`,
      finalDocumentHash ? `Hash PDF final: ${finalDocumentHash}` : '',
      appUrl ? `Acesso: ${appUrl}` : '',
      privacyTextLine()
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildReleasedServiceReportsEmailTemplate({
  projectCode,
  projectName,
  rdoNumber,
  rdoDate,
  reports = [],
  appUrl,
  manualRelease = false
}) {
  const safeProjectCode = escapeHtml(projectCode || '---');
  const safeProjectName = escapeHtml(projectName || 'Sem projeto');
  const safeRdoNumber = escapeHtml(rdoNumber || '');
  const safeRdoDate = escapeHtml(rdoDate || '');
  const safeAppUrl = escapeHtml(appUrl || '');
  const rdoLabel = safeRdoNumber ? `RDO ${safeRdoNumber}` : 'RDO';
  const reportCount = reports.length;
  const plural = reportCount === 1 ? '' : 's';
  const title = 'Relatórios de serviço liberados';
  const intro = manualRelease
    ? `${reportCount} relatório${plural} de serviço do projeto ${safeProjectCode} - ${safeProjectName} ${reportCount === 1 ? 'foi liberado' : 'foram liberados'} para o cliente pelo gestor.`
    : `Com a assinatura do ${rdoLabel}, ${reportCount} relatório${plural} de serviço do projeto ${safeProjectCode} - ${safeProjectName} ${reportCount === 1 ? 'foi liberado' : 'foram liberados'}.`;
  const reportLines = reports.map(report => {
    const number = report.sequenceNumber == null ? '' : ` ${report.sequenceNumber}`;
    const date = report.reportDate ? ` - ${formatEmailDate(report.reportDate)}` : '';
    return `${report.reportType}${number}${date}`;
  });
  const reportItems = reportLines
    .map(line => `<li>${escapeHtml(line)}</li>`)
    .join('');
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Projeto:</strong> ${safeProjectCode} - ${safeProjectName}</div>
        <div><strong>${manualRelease ? 'RDO vinculado' : 'RDO assinado'}:</strong> ${rdoLabel}</div>
        <div><strong>Data do RDO:</strong> ${safeRdoDate}</div>
        <div><strong>Relatórios liberados:</strong></div>
        <ul style="margin:8px 0 0 20px;padding:0">${reportItems}</ul>
      </div>
    </div>
    <p style="font-size:14px;line-height:1.7;margin:16px 0 0">Os PDFs dos relatórios liberados seguem anexados a este e-mail.</p>
    ${safeAppUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0">Acesse o sistema: <a href="${safeAppUrl}" style="color:#30503a">${safeAppUrl}</a></p>` : ''}
  `;
  const footer = 'Este envio foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] Relatórios de serviço liberados - ${projectCode || 'Projeto'}`,
    text: [
      manualRelease
        ? `${reportCount} relatório${plural} de serviço ${reportCount === 1 ? 'foi liberado' : 'foram liberados'} para o cliente pelo gestor.`
        : `Com a assinatura do ${rdoNumber ? `RDO ${rdoNumber}` : 'RDO'}, ${reportCount} relatório${plural} de serviço ${reportCount === 1 ? 'foi liberado' : 'foram liberados'}.`,
      '',
      `Projeto: ${projectCode || '---'} - ${projectName || 'Sem projeto'}`,
      `Data do RDO: ${rdoDate || '-'}`,
      'Relatórios liberados:',
      ...reportLines.map(line => `- ${line}`),
      '',
      'Os PDFs dos relatórios liberados seguem anexados a este e-mail.',
      appUrl ? `Acesso: ${appUrl}` : '',
      privacyTextLine()
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildSurveyInviteEmailTemplate({ clientName, projectCode, projectName, surveyUrl, optOutUrl, expiresLabel }) {
  const title = 'Pesquisa de satisfação';
  const intro = `Gostaríamos de ouvir sua opinião sobre o projeto ${projectCode} - ${projectName}.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Cliente:</strong> ${clientName}</div>
        <div><strong>Projeto:</strong> ${projectCode} - ${projectName}</div>
        <div><strong>Prazo:</strong> ${expiresLabel}</div>
      </div>
    </div>
    <p style="font-size:14px;line-height:1.7;margin:16px 0">Sua resposta nos ajuda a melhorar continuamente nossos serviços.</p>
    <p style="margin:0 0 16px"><a href="${surveyUrl}" style="display:inline-block;background:#30503a;color:#fff;text-decoration:none;padding:12px 16px;border-radius:10px;font-weight:700">Responder pesquisa</a></p>
    <p style="font-size:13px;line-height:1.7;margin:0 0 8px">Se preferir, copie e cole este link no navegador:</p>
    <p style="font-size:12px;line-height:1.7;word-break:break-all;margin:0 0 16px">${surveyUrl}</p>
    <p style="font-size:12px;line-height:1.7;margin:0 0 8px">Aviso de privacidade: ao responder, trataremos seu e-mail, respostas, comentários, IP e dados do navegador/dispositivo para gestão de qualidade e melhoria do serviço, com base em legítimo interesse. Canal de privacidade: <a href="mailto:${PRIVACY_CONTACT}" style="color:#30503a">${PRIVACY_CONTACT}</a>.</p>
    ${optOutUrl ? `<p style="font-size:12px;line-height:1.7;margin:0">Para parar de receber lembretes desta pesquisa, acesse: <a href="${optOutUrl}" style="color:#30503a">${optOutUrl}</a></p>` : ''}
  `;
  const footer = 'Este envio foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] Pesquisa de satisfação - ${projectCode}`,
    text: [
      `Gostaríamos de ouvir sua opinião sobre o projeto ${projectCode} - ${projectName}.`,
      '',
      `Cliente: ${clientName}`,
      `Projeto: ${projectCode} - ${projectName}`,
      `Prazo: ${expiresLabel}`,
      '',
      `Responder pesquisa: ${surveyUrl}`,
      `Aviso de privacidade: ao responder, trataremos seu e-mail, respostas, comentários, IP e dados do navegador/dispositivo para gestão de qualidade e melhoria do serviço, com base em legítimo interesse. Canal: ${PRIVACY_CONTACT}`,
      optOutUrl ? `Parar lembretes: ${optOutUrl}` : ''
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildSurveyReminderEmailTemplate({ clientName, projectCode, projectName, surveyUrl, optOutUrl, daysRemaining }) {
  const expiresLabel = daysRemaining > 0 ? `${daysRemaining} dia${daysRemaining !== 1 ? 's' : ''}` : 'em breve';
  const title = 'Lembrete: pesquisa de satisfação';
  const intro = `A pesquisa de satisfação do projeto ${projectCode} - ${projectName} ainda está disponível.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Cliente:</strong> ${clientName}</div>
        <div><strong>Projeto:</strong> ${projectCode} - ${projectName}</div>
        <div><strong>Disponível por:</strong> ${expiresLabel}</div>
      </div>
    </div>
    <p style="margin:16px 0"><a href="${surveyUrl}" style="display:inline-block;background:#30503a;color:#fff;text-decoration:none;padding:12px 16px;border-radius:10px;font-weight:700">Responder pesquisa</a></p>
    <p style="font-size:12px;line-height:1.7;word-break:break-all;margin:0 0 16px">${surveyUrl}</p>
    <p style="font-size:12px;line-height:1.7;margin:0 0 8px">Aviso de privacidade: ao responder, trataremos seu e-mail, respostas, comentários, IP e dados do navegador/dispositivo para gestão de qualidade e melhoria do serviço, com base em legítimo interesse. Canal de privacidade: <a href="mailto:${PRIVACY_CONTACT}" style="color:#30503a">${PRIVACY_CONTACT}</a>.</p>
    ${optOutUrl ? `<p style="font-size:12px;line-height:1.7;margin:0">Para parar de receber lembretes desta pesquisa, acesse: <a href="${optOutUrl}" style="color:#30503a">${optOutUrl}</a></p>` : ''}
  `;
  const footer = 'Este envio foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] Lembrete de pesquisa de satisfação - ${projectCode}`,
    text: [
      `A pesquisa de satisfação do projeto ${projectCode} - ${projectName} ainda está disponível.`,
      '',
      `Cliente: ${clientName}`,
      `Disponível por: ${expiresLabel}`,
      '',
      `Responder pesquisa: ${surveyUrl}`,
      `Aviso de privacidade: ao responder, trataremos seu e-mail, respostas, comentários, IP e dados do navegador/dispositivo para gestão de qualidade e melhoria do serviço, com base em legítimo interesse. Canal: ${PRIVACY_CONTACT}`,
      optOutUrl ? `Parar lembretes: ${optOutUrl}` : ''
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildSurveyRespondedEmailTemplate({ clientName, projectCode, projectName, nps, appUrl }) {
  const title = 'Pesquisa de satisfação respondida';
  const intro = `O cliente ${clientName} respondeu a pesquisa de satisfação do projeto ${projectCode} - ${projectName}.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Cliente:</strong> ${clientName}</div>
        <div><strong>Projeto:</strong> ${projectCode} - ${projectName}</div>
        <div><strong>NPS:</strong> ${nps ?? '-'}</div>
      </div>
    </div>
    ${appUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0">Acesse o sistema em: <a href="${appUrl}" style="color:#30503a">${appUrl}</a></p>` : ''}
    ${privacyHtmlLine()}
  `;
  const footer = 'Este envio foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] Pesquisa respondida - ${projectCode}`,
    text: [
      `O cliente ${clientName} respondeu a pesquisa de satisfação.`,
      '',
      `Projeto: ${projectCode} - ${projectName}`,
      `NPS: ${nps ?? '-'}`,
      appUrl ? `Acesso: ${appUrl}` : '',
      privacyTextLine()
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildSurveyExpiredEmailTemplate({ clientName, projectCode, projectName, emailTo, sentAt, expiresAt, appUrl }) {
  const title = 'Pesquisa de satisfação expirada';
  const intro = `A pesquisa de satisfação do projeto ${projectCode} - ${projectName} expirou sem resposta do cliente.`;
  const body = `
    <div style="background:#fff8f8;border:1px solid #f5c6c6;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Cliente:</strong> ${clientName}</div>
        <div><strong>Projeto:</strong> ${projectCode} - ${projectName}</div>
        <div><strong>E-mail enviado:</strong> ${emailTo}</div>
        <div><strong>Enviada em:</strong> ${sentAt}</div>
        <div><strong>Expirada em:</strong> ${expiresAt}</div>
      </div>
    </div>
    ${appUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0">Acesse o sistema para reenviar a pesquisa: <a href="${appUrl}" style="color:#30503a">${appUrl}</a></p>` : ''}
  `;
  const footer = 'Este envio foi gerado automaticamente pelo sistema Filtrovali.';

  return {
    subject: `[Filtrovali] Pesquisa expirada - ${projectCode}`,
    text: [
      `A pesquisa de satisfação do projeto ${projectCode} - ${projectName} expirou sem resposta do cliente.`,
      '',
      `Cliente: ${clientName}`,
      `E-mail enviado: ${emailTo}`,
      `Enviada em: ${sentAt}`,
      `Expirada em: ${expiresAt}`,
      appUrl ? `Acesso: ${appUrl}` : '',
      privacyTextLine()
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

export function buildProjectWorkflowClientRegistrationEmailTemplate({
  projectCode,
  projectName,
  clientName,
  leaderName,
  appUrl
}) {
  const safeProjectCode = escapeHtml(projectCode);
  const safeProjectName = escapeHtml(projectName);
  const safeClientName = escapeHtml(clientName);
  const safeLeaderName = escapeHtml(leaderName);
  const safeAppUrl = escapeHtml(appUrl);
  const title = 'Cadastro de cliente solicitado';
  const intro = `O Líder de Projetos ${safeLeaderName || ''} confirmou, na Análise inicial do projeto ${safeProjectCode} - ${safeProjectName}, que é necessário providenciar o cadastro da Filtrovali junto ao cliente.`;
  const body = `
    <div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:16px">
      <div style="font-size:14px;line-height:1.8">
        <div><strong>Cliente:</strong> ${safeClientName}</div>
        <div><strong>Projeto:</strong> ${safeProjectCode} - ${safeProjectName}</div>
        <div><strong>Líder de Projetos:</strong> ${safeLeaderName || 'Não informado'}</div>
      </div>
    </div>
    <p style="font-size:14px;line-height:1.7;margin:16px 0 0">Providencie o cadastro e marque "Concluído" na Análise inicial do projeto quando finalizado.</p>
    ${safeAppUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0"><a href="${safeAppUrl}" style="display:inline-block;background:#30503a;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:700">Abrir gestão do projeto</a></p>` : ''}
  `;
  const footer = 'Aviso automático da Gestão de Projetos Filtrovali.';

  return {
    subject: `[Filtrovali] Cadastro de cliente · ${projectCode} - ${projectName}`,
    text: [
      `O Líder de Projetos ${leaderName || ''} confirmou, na Análise inicial do projeto ${projectCode} - ${projectName}, que é necessário providenciar o cadastro da Filtrovali junto ao cliente.`,
      '',
      `Cliente: ${clientName}`,
      `Projeto: ${projectCode} - ${projectName}`,
      `Líder de Projetos: ${leaderName || 'Não informado'}`,
      '',
      'Providencie o cadastro e marque "Concluído" na Análise inicial do projeto quando finalizado.',
      appUrl ? `Abrir projeto: ${appUrl}` : ''
    ].filter(Boolean).join('\n'),
    html: wrapEmailHtml({ title, intro, body, footer })
  };
}

// ---------------------------------------------------------------------------
// Alertas operacionais (status, erros, abuso). Mesmo layout dos demais e-mails;
// o conteúdo (rótulos, problemas) vem montado de lib/operations.
const OPERATIONAL_TONES = {
  alert: { label: 'Requer atenção', color: '#9a3412', background: '#fff7ed', border: '#fdba74', accent: '#ea580c' },
  error: { label: 'Erro', color: '#991b1b', background: '#fef2f2', border: '#fca5a5', accent: '#dc2626' },
  ok: { label: 'Normalizado', color: '#30503a', background: '#eef4ef', border: '#b7cfbe', accent: '#30503a' }
};

function operationalRowsHtml(rows) {
  const safeRows = (rows || []).filter(row => row && row[1] !== undefined && row[1] !== null && row[1] !== '');
  if (!safeRows.length) return '';
  return `
      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;font-size:13px;line-height:1.5">
        ${safeRows.map(([label, value]) => `
        <tr>
          <td valign="top" style="padding:4px 12px 4px 0;color:#6b7280;white-space:nowrap;width:1%">${escapeHtml(label)}</td>
          <td valign="top" style="padding:4px 0;color:#1a1a1a;word-break:break-word">${escapeHtml(value)}</td>
        </tr>`).join('')}
      </table>`;
}

function operationalSectionHtml(section, tone) {
  const code = (section.code || []).length
    ? `<pre style="margin:10px 0 0;padding:10px 12px;background:#f3f4f6;border-radius:8px;font-family:Consolas,Menlo,monospace;font-size:11px;line-height:1.5;color:#374151;white-space:pre-wrap;word-break:break-word">${escapeHtml(section.code.join('\n'))}</pre>`
    : '';
  const note = section.note
    ? `<p style="margin:8px 0 0;font-size:12px;line-height:1.6;color:#6b7280">${escapeHtml(section.note)}</p>`
    : '';
  return `
    <div style="border:1px solid #d7dfda;border-left:4px solid ${section.accent || tone.accent};border-radius:10px;padding:14px 16px;margin:0 0 12px;background:#ffffff">
      ${section.title ? `<div style="font-size:14px;font-weight:700;color:#1a1a1a;margin:0 0 6px">${escapeHtml(section.title)}</div>` : ''}
      ${section.description ? `<div style="font-size:13px;line-height:1.6;color:#374151;margin:0 0 6px">${escapeHtml(section.description)}</div>` : ''}
      ${operationalRowsHtml(section.rows)}
      ${note}
      ${code}
    </div>`;
}

export function buildOperationalEmailTemplate({
  subject,
  text,
  tone = 'alert',
  title,
  intro,
  summaryRows = [],
  sections = [],
  actionUrl,
  actionLabel = 'Abrir painel de operações',
  footer = 'Alerta operacional gerado automaticamente pelo filtroAPP.'
}) {
  const palette = OPERATIONAL_TONES[tone] || OPERATIONAL_TONES.alert;
  const safeActionUrl = /^https?:\/\//i.test(String(actionUrl || '')) ? escapeHtml(actionUrl) : '';
  const body = `
    <p style="margin:0 0 16px"><span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${palette.background};border:1px solid ${palette.border};color:${palette.color};font-size:12px;font-weight:700;letter-spacing:0.02em">${escapeHtml(palette.label)}</span></p>
    ${summaryRows.length ? `<div style="background:#f8faf8;border:1px solid #d7dfda;border-radius:12px;padding:12px 16px;margin:0 0 16px">${operationalRowsHtml(summaryRows)}</div>` : ''}
    ${sections.map(section => operationalSectionHtml(section, palette)).join('')}
    ${safeActionUrl ? `<p style="font-size:14px;line-height:1.7;margin:16px 0 0"><a href="${safeActionUrl}" style="display:inline-block;background:#30503a;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:700">${escapeHtml(actionLabel)}</a></p>` : ''}
  `;
  return {
    subject,
    text,
    html: wrapEmailHtml({ title: escapeHtml(title), intro: escapeHtml(intro), body, footer: escapeHtml(footer) })
  };
}
