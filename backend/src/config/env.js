import 'dotenv/config';
import path from 'node:path';
import { z } from 'zod';

function emptyToUndefined(value) {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  return text === '' ? undefined : text;
}

function requiredString(name) {
  return z.preprocess(
    emptyToUndefined,
    z.string({
      required_error: `${name} deve ser configurado.`,
      invalid_type_error: `${name} deve ser texto.`
    }).min(1, `${name} deve ser configurado.`)
  );
}

function stringWithDefault(defaultValue = '') {
  return z.preprocess(emptyToUndefined, z.string().default(defaultValue));
}

function integerWithDefault(name, defaultValue, { min, max } = {}) {
  let schema = z.number({
    invalid_type_error: `${name} deve ser numerico.`
  }).int(`${name} deve ser inteiro.`);
  if (min !== undefined) schema = schema.min(min, `${name} deve ser maior ou igual a ${min}.`);
  if (max !== undefined) schema = schema.max(max, `${name} deve ser menor ou igual a ${max}.`);

  return z.preprocess(value => {
    const normalized = emptyToUndefined(value);
    return normalized === undefined ? defaultValue : Number(normalized);
  }, schema);
}

function numberWithDefault(name, defaultValue, { min, max } = {}) {
  let schema = z.number({
    invalid_type_error: `${name} deve ser numerico.`
  }).finite(`${name} deve ser finito.`);
  if (min !== undefined) schema = schema.min(min, `${name} deve ser maior ou igual a ${min}.`);
  if (max !== undefined) schema = schema.max(max, `${name} deve ser menor ou igual a ${max}.`);

  return z.preprocess(value => {
    const normalized = emptyToUndefined(value);
    return normalized === undefined ? defaultValue : Number(normalized);
  }, schema);
}

function booleanWithDefault(name, defaultValue) {
  return z.preprocess(value => {
    const normalized = emptyToUndefined(value);
    if (normalized === undefined) return defaultValue;
    const lower = String(normalized).toLowerCase();
    if (['1', 'true', 'yes', 'on'].includes(lower)) return true;
    if (['0', 'false', 'no', 'off'].includes(lower)) return false;
    return normalized;
  }, z.boolean({ invalid_type_error: `${name} deve ser booleano (true/false).` }));
}

export const DEFAULT_SESSION_BEARER_BROWSER_UNTIL = '2026-12-20T00:00:00-03:00';

function bearerBrowserUntil(value, nodeEnv) {
  if (value && value.toLowerCase() === 'never') return null;
  if (value) return new Date(value);
  return nodeEnv === 'production' ? new Date(DEFAULT_SESSION_BEARER_BROWSER_UNTIL) : null;
}

function parseOrigins(value) {
  return String(value || '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
}

function parseList(value) {
  return String(value || '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
}

export function parseTrustProxy(value) {
  const raw = String(value || '').trim();
  if (!raw) return false;
  const lower = raw.toLowerCase();
  if (['0', 'false', 'no', 'off'].includes(lower)) return false;
  if (/^\d+$/.test(raw)) return Number(raw);
  if (['true', 'yes', 'on'].includes(lower)) return true;
  return raw;
}

export function assertProductionTrustProxyConfigured({ nodeEnv, trustProxyConfigured, trustProxy = false }) {
  if (nodeEnv !== 'production') return;
  if (!trustProxyConfigured) {
    throw new Error('TRUST_PROXY deve ser configurado explicitamente em produção. Use false apenas se o backend não estiver atrás de proxy.');
  }
  if (trustProxy === true) {
    throw new Error('TRUST_PROXY=true é inseguro em produção. Configure false, um hop count numérico ou uma lista explícita de proxies/CIDRs.');
  }
}

// Sem ALLOWED_ORIGIN o CORS aceita qualquer origem (app.js); em produção isso
// precisa ser explícito.
export function assertProductionAllowedOriginConfigured({ nodeEnv, allowedOrigin }) {
  if (nodeEnv !== 'production') return;
  if (!String(allowedOrigin || '').split(',').some(origin => origin.trim())) {
    throw new Error('ALLOWED_ORIGIN deve ser configurado em produção (origens do frontend, separadas por vírgula); vazio liberaria qualquer origem no CORS.');
  }
}

export function assertProductionSignatureTokenSecretConfigured({ nodeEnv, signatureTokenSecret }) {
  if (nodeEnv !== 'production') return;
  if (!signatureTokenSecret) {
    throw new Error('SIGNATURE_TOKEN_SECRET deve ser configurado explicitamente em produção.');
  }
}

export function assertProductionSurveyTokenSecretConfigured({ nodeEnv, surveyTokenSecret }) {
  if (nodeEnv !== 'production') return;
  if (!surveyTokenSecret) {
    throw new Error('SURVEY_TOKEN_SECRET deve ser configurado explicitamente em produção.');
  }
}

export function assertProductionApiTokenHashKeyConfigured({ nodeEnv, apiTokenHashKeyV1 }) {
  if (nodeEnv !== 'production') return;
  if (!apiTokenHashKeyV1 || apiTokenHashKeyV1.length < 32) {
    throw new Error('API_TOKEN_HASH_KEY_V1 deve ser configurado em produção com pelo menos 32 caracteres.');
  }
}

const rawEnvSchema = z.object({
  NODE_ENV: stringWithDefault('development'),
  PORT: integerWithDefault('PORT', 4000, { min: 1, max: 65535 }),
  DATABASE_URL: requiredString('DATABASE_URL'),
  DATABASE_CONNECTION_LIMIT: integerWithDefault('DATABASE_CONNECTION_LIMIT', 10, { min: 1, max: 50 }),
  DATABASE_CONNECT_TIMEOUT_MS: integerWithDefault('DATABASE_CONNECT_TIMEOUT_MS', 5000, { min: 100, max: 60000 }),
  DATABASE_IDLE_TIMEOUT_MS: integerWithDefault('DATABASE_IDLE_TIMEOUT_MS', 30000, { min: 1000, max: 600000 }),
  DATABASE_STATEMENT_TIMEOUT_MS: integerWithDefault('DATABASE_STATEMENT_TIMEOUT_MS', 30000, { min: 1000, max: 300000 }),
  DATABASE_LOCK_TIMEOUT_MS: integerWithDefault('DATABASE_LOCK_TIMEOUT_MS', 5000, { min: 100, max: 60000 }),
  DATABASE_IDLE_TRANSACTION_TIMEOUT_MS: integerWithDefault('DATABASE_IDLE_TRANSACTION_TIMEOUT_MS', 30000, { min: 1000, max: 600000 }),
  RESOURCE_LIST_CACHE_TTL_MS: integerWithDefault('RESOURCE_LIST_CACHE_TTL_MS', 60000, { min: 0 }),
  DASHBOARD_CACHE_TTL_MS: integerWithDefault('DASHBOARD_CACHE_TTL_MS', 60000, { min: 0 }),
  ASSETS_DIR: stringWithDefault(path.resolve(process.cwd(), 'assets')),
  REPORTS_DIR: stringWithDefault(''),
  UPLOAD_DIR: stringWithDefault(''),
  APP_URL: stringWithDefault(''),
  ALLOWED_ORIGIN: stringWithDefault(''),
  TRUST_PROXY: z.preprocess(emptyToUndefined, z.string().optional()),
  SMTP_HOST: stringWithDefault(''),
  SMTP_PORT: integerWithDefault('SMTP_PORT', 587, { min: 1, max: 65535 }),
  SMTP_SECURE: booleanWithDefault('SMTP_SECURE', false),
  SMTP_AUTH_MODE: z.preprocess(emptyToUndefined, z.enum(['password', 'oauth2']).optional()),
  SMTP_USER: stringWithDefault(''),
  SMTP_PASS: stringWithDefault(''),
  SMTP_FROM: stringWithDefault(''),
  SMTP_TEST_DEST: stringWithDefault(''),
  MICROSOFT_TENANT_ID: stringWithDefault(''),
  MICROSOFT_CLIENT_ID: stringWithDefault(''),
  MICROSOFT_CLIENT_SECRET: stringWithDefault(''),
  SEND_CLIENT_EMAILS: booleanWithDefault('SEND_CLIENT_EMAILS', true),
  TWO_FACTOR_ENFORCEMENT: z.preprocess(
    value => { const v = emptyToUndefined(value); return v === undefined ? undefined : String(v).trim().toLowerCase(); },
    z.enum(['on', 'off'], { errorMap: () => ({ message: 'TWO_FACTOR_ENFORCEMENT deve ser on ou off.' }) }).optional()
  ),
  SESSION_ABSOLUTE_HOURS: integerWithDefault('SESSION_ABSOLUTE_HOURS', 168, { min: 1, max: 8760 }),
  SESSION_REMEMBER_DAYS: integerWithDefault('SESSION_REMEMBER_DAYS', 30, { min: 1, max: 365 }),
  SESSION_IDLE_HOURS: integerWithDefault('SESSION_IDLE_HOURS', 12, { min: 0, max: 720 }),
  SESSION_COOKIE_SECURE: z.preprocess(
    value => { const v = emptyToUndefined(value); if (v === undefined) return undefined; const l = String(v).toLowerCase(); return ['1', 'true', 'yes', 'on'].includes(l) ? true : ['0', 'false', 'no', 'off'].includes(l) ? false : v; },
    z.boolean({ invalid_type_error: 'SESSION_COOKIE_SECURE deve ser booleano (true/false).' }).optional()
  ),
  SESSION_BEARER_BROWSER_UNTIL: z.preprocess(
    value => { const v = emptyToUndefined(value); return v === undefined ? undefined : String(v).trim(); },
    z.string().refine(v => v.toLowerCase() === 'never' || !Number.isNaN(Date.parse(v)), {
      message: 'SESSION_BEARER_BROWSER_UNTIL deve ser uma data ISO (ex.: 2026-12-20) ou "never".'
    }).optional()
  ),
  PRIVACY_NOTIFICATION_EMAIL: stringWithDefault(''),
  LGPD_NOTIFICATION_EMAIL: stringWithDefault(''),
  ZAPSIGN_API_TOKEN: stringWithDefault(''),
  ZAPSIGN_REFRESH_TOKEN: stringWithDefault(''),
  APSIGN_REFRESH_TOKEN: stringWithDefault(''),
  ZAPSIGN_USERNAME: stringWithDefault(''),
  ZAPSIGN_LOGIN: stringWithDefault(''),
  ZAPSIGN_EMAIL: stringWithDefault(''),
  ZAPSIGN_PASSWORD: stringWithDefault(''),
  ZAPSIGN_SENHA: stringWithDefault(''),
  ZAPSIGN_ORGANIZATION_ID: stringWithDefault(''),
  ZAPSIGN_ORG_ID: stringWithDefault(''),
  SURVEY_TOKEN_SECRET: stringWithDefault(''),
  SURVEY_TOKEN_SECRET_PREVIOUS: stringWithDefault(''),
  SIGNATURE_TOKEN_SECRET: stringWithDefault(''),
  SIGNATURE_TOKEN_SECRET_PREVIOUS: stringWithDefault(''),
  API_TOKEN_HASH_KEY_V1: stringWithDefault(''),
  CONECTA_RH_API_URL: stringWithDefault(),
  CONECTA_RH_READ_TOKEN: stringWithDefault(),
  CONECTA_RH_COMPANY_ID: z.preprocess(emptyToUndefined, z.uuid().optional()),
  CONECTA_RH_ALERT_AFTER_FAILURES: integerWithDefault('CONECTA_RH_ALERT_AFTER_FAILURES', 3, { min: 1, max: 100 }),
  CRM_PLANNING_TENANT_ID: stringWithDefault('filtrovali'),
  CRM_PLANNING_ENVIRONMENT: z.preprocess(emptyToUndefined, z.enum(['production', 'sandbox']).optional()),
  API_TOKEN_ACTIVE_KEY_VERSION: integerWithDefault('API_TOKEN_ACTIVE_KEY_VERSION', 1, { min: 1 }),
  API_TOKEN_GLOBAL_MAX_PAGE_SIZE: integerWithDefault('API_TOKEN_GLOBAL_MAX_PAGE_SIZE', 500, { min: 1, max: 500 }),
  API_TOKEN_DEFAULT_REQUESTS_PER_MINUTE: integerWithDefault('API_TOKEN_DEFAULT_REQUESTS_PER_MINUTE', 60, { min: 1 }),
  API_TOKEN_DEFAULT_REQUESTS_PER_DAY: integerWithDefault('API_TOKEN_DEFAULT_REQUESTS_PER_DAY', 10000, { min: 1 }),
  API_TOKEN_DEFAULT_ROWS_PER_DAY: integerWithDefault('API_TOKEN_DEFAULT_ROWS_PER_DAY', 500000, { min: 1 }),
  API_TOKEN_COARSE_IP_REQUESTS_PER_MINUTE: integerWithDefault('API_TOKEN_COARSE_IP_REQUESTS_PER_MINUTE', 300, { min: 1 }),
  API_TOKEN_LOG_RETENTION_DAYS: integerWithDefault('API_TOKEN_LOG_RETENTION_DAYS', 365, { min: 1 }),
  API_TOKEN_MAX_OVERLAP_MINUTES: integerWithDefault('API_TOKEN_MAX_OVERLAP_MINUTES', 60, { min: 0, max: 1440 }),
  ASSINATURAS_MAX_PDF_MB: integerWithDefault('ASSINATURAS_MAX_PDF_MB', 200, { min: 1 }),
  PROJECT_DOCUMENT_MAX_MB: integerWithDefault('PROJECT_DOCUMENT_MAX_MB', 20, { min: 1, max: 100 }),
  ASSINATURAS_MAX_PAGES: integerWithDefault('ASSINATURAS_MAX_PAGES', 500, { min: 1 }),
  ASSINATURAS_MAX_SIGNERS: integerWithDefault('ASSINATURAS_MAX_SIGNERS', 20, { min: 1 }),
  ASSINATURAS_TOKEN_MAX_DAYS: integerWithDefault('ASSINATURAS_TOKEN_MAX_DAYS', 90, { min: 1 }),
  ASSINATURAS_DELETED_RETENTION_DAYS: integerWithDefault('ASSINATURAS_DELETED_RETENTION_DAYS', 90, { min: 0 }),
  ASSINATURAS_PREVIEW_SCALE: numberWithDefault('ASSINATURAS_PREVIEW_SCALE', 1.5, { min: 0.1, max: 4 }),
  ASSINATURAS_PREVIEW_CONCURRENCY: integerWithDefault('ASSINATURAS_PREVIEW_CONCURRENCY', 1, { min: 1, max: 4 }),
  DATA_RETENTION_JOB_ENABLED: booleanWithDefault('DATA_RETENTION_JOB_ENABLED', false),
  COLLABORATOR_RETENTION_ENABLED: booleanWithDefault('COLLABORATOR_RETENTION_ENABLED', false),
  SURVEY_RESPONSE_RETENTION_ENABLED: booleanWithDefault('SURVEY_RESPONSE_RETENTION_ENABLED', false),
  PROJECT_FILE_RETENTION_ENABLED: booleanWithDefault('PROJECT_FILE_RETENTION_ENABLED', false),
  BACKGROUND_JOBS_IN_API: booleanWithDefault('BACKGROUND_JOBS_IN_API', true),
  ZAPSIGN_API_BASE_URL: stringWithDefault('https://api.zapsign.com.br/api/v1'),
  LIBREOFFICE_BINARY: stringWithDefault('soffice'),
  DOCX_TO_PDF_TIMEOUT_MS: integerWithDefault('DOCX_TO_PDF_TIMEOUT_MS', 60000, { min: 1 }),
  DATABOOK_PYTHON: stringWithDefault('python3'),
  DATABOOK_TIMEOUT_MS: integerWithDefault('DATABOOK_TIMEOUT_MS', 600000, { min: 1 }),
  DATABOOK_HUNSPELL: stringWithDefault('hunspell'),
  DATABOOK_HUNSPELL_DICT: stringWithDefault('pt_BR'),
  OPENAI_API_KEY: stringWithDefault(''),
  OPENAI_MODEL: stringWithDefault('gpt-6-luna'),
  OPENAI_REASONING_EFFORT: z.preprocess(emptyToUndefined, z.enum(['none', 'minimal', 'low', 'medium', 'high']).default('low')),
  OPENAI_TIMEOUT_MS: integerWithDefault('OPENAI_TIMEOUT_MS', 30000, { min: 1000 }),
  // Leitura dos tickets de contagem de partículas (feature 045): modelo e esforço próprios.
  // Padrão gpt-6.2-sol/low, escolhido pela avaliação de 22/12/2026: o modelo geral (Luna) confirmou leituras com dígito
  // errado. Não cai em OPENAI_MODEL de propósito.
  OPENAI_OCR_MODEL: stringWithDefault('gpt-6.2-sol'),
  OPENAI_OCR_REASONING_EFFORT: z.preprocess(emptyToUndefined, z.enum(['none', 'minimal', 'low', 'medium', 'high']).default('low')),
  // Teto de gasto da OpenAI no sistema (pilar 10.2), em tokens (entrada + saída),
  // somando todos os usuários; persistido no banco. 0 desliga o teto correspondente.
  OPENAI_DAILY_TOKEN_BUDGET: integerWithDefault('OPENAI_DAILY_TOKEN_BUDGET', 1_500_000, { min: 0 }),
  OPENAI_MONTHLY_TOKEN_BUDGET: integerWithDefault('OPENAI_MONTHLY_TOKEN_BUDGET', 20_000_000, { min: 0 }),
  OPENAI_USER_DAILY_CALLS: integerWithDefault('OPENAI_USER_DAILY_CALLS', 100, { min: 0 }),
  OPENAI_BUDGET_ALERT_PERCENT: integerWithDefault('OPENAI_BUDGET_ALERT_PERCENT', 80, { min: 1, max: 100 }),
  // Opcional: preço médio por milhão de tokens (USD) só para mostrar estimativa de custo.
  OPENAI_USD_PER_MILLION_TOKENS: numberWithDefault('OPENAI_USD_PER_MILLION_TOKENS', 0, { min: 0 }),
  // Google Maps (simulador de transporte do Efetivo): off, fake (testes) ou real. Tetos diários de chamadas no banco.
  GOOGLE_MAPS_MODE: z.preprocess(emptyToUndefined, z.enum(['off', 'fake', 'real']).default('off')),
  GOOGLE_MAPS_API_KEY: stringWithDefault(''),
  GOOGLE_MAPS_MAX_DIA: integerWithDefault('GOOGLE_MAPS_MAX_DIA', 300, { min: 1 }),
  GOOGLE_MAPS_MAX_DIA_SUGESTOES: integerWithDefault('GOOGLE_MAPS_MAX_DIA_SUGESTOES', 300, { min: 1 }),
  // Detecção de abuso (pilar 10.3): limites por janela; acima deles sai alerta.
  ABUSE_WINDOW_MINUTES: integerWithDefault('ABUSE_WINDOW_MINUTES', 15, { min: 5, max: 1440 }),
  ABUSE_LOGIN_FAILURES_TOTAL: integerWithDefault('ABUSE_LOGIN_FAILURES_TOTAL', 100, { min: 1 }),
  ABUSE_LOGIN_FAILURES_PER_IP: integerWithDefault('ABUSE_LOGIN_FAILURES_PER_IP', 30, { min: 1 }),
  ABUSE_LOGIN_FAILURES_PER_ACCOUNT: integerWithDefault('ABUSE_LOGIN_FAILURES_PER_ACCOUNT', 15, { min: 1 }),
  ABUSE_RATE_LIMIT_HITS: integerWithDefault('ABUSE_RATE_LIMIT_HITS', 50, { min: 1 }),
  ABUSE_MONITOR_FLUSH_MS: integerWithDefault('ABUSE_MONITOR_FLUSH_MS', 30_000, { min: 1000 }),
  OMIE_TIMEOUT_MS: integerWithDefault('OMIE_TIMEOUT_MS', 30000, { min: 1000 }),
  ZAPSIGN_TIMEOUT_MS: integerWithDefault('ZAPSIGN_TIMEOUT_MS', 30000, { min: 1000 }),
  REMOTE_IMAGE_TIMEOUT_MS: integerWithDefault('REMOTE_IMAGE_TIMEOUT_MS', 15000, { min: 1000 }),
  HEALTH_DB_TIMEOUT_MS: integerWithDefault('HEALTH_DB_TIMEOUT_MS', 2000, { min: 100 }),
  PRISMA_SLOW_QUERY_MS: integerWithDefault('PRISMA_SLOW_QUERY_MS', 0, { min: 0 }),
  SLOW_OPERATION_LOG_MS: integerWithDefault('SLOW_OPERATION_LOG_MS', 0, { min: 0 }),
  HTTP_PERFORMANCE_ENABLED: booleanWithDefault('HTTP_PERFORMANCE_ENABLED', false),
  ACOMPANHAMENTO_READ_CACHE_ENABLED: booleanWithDefault('ACOMPANHAMENTO_READ_CACHE_ENABLED', false),
  ACOMPANHAMENTO_RESPONSE_CACHE_ENABLED: booleanWithDefault('ACOMPANHAMENTO_RESPONSE_CACHE_ENABLED', true),
  ACOMPANHAMENTO_MONTHLY_CACHE_ENABLED: booleanWithDefault('ACOMPANHAMENTO_MONTHLY_CACHE_ENABLED', true),
  ACOMPANHAMENTO_REFERENCE_CACHE_ENABLED: booleanWithDefault('ACOMPANHAMENTO_REFERENCE_CACHE_ENABLED', true),
  ACOMPANHAMENTO_PROGRESS_CACHE_ENABLED: booleanWithDefault('ACOMPANHAMENTO_PROGRESS_CACHE_ENABLED', true),
  HTTP_PERFORMANCE_WINDOW_MS: integerWithDefault('HTTP_PERFORMANCE_WINDOW_MS', 900000, { min: 1000, max: 86400000 }),
  HTTP_PERFORMANCE_SAMPLE_MS: integerWithDefault('HTTP_PERFORMANCE_SAMPLE_MS', 100, { min: 10, max: 1000 }),
  OPERATIONS_BACKUP_STATUS_FILE: stringWithDefault(''),
  OPERATIONS_RESTORE_STATUS_FILE: stringWithDefault(''),
  // Escrito só pelo backup que envia ao B2 (diário/mensal); o local de 5 em 5 h não mexe nele.
  OPERATIONS_OFFSITE_BACKUP_STATUS_FILE: stringWithDefault('/ops-status/offsite-latest.json'),
  OPERATIONS_DEPLOY_STATUS_FILE: stringWithDefault('/ops-status/deploy-latest.json'),
  OPERATIONS_REQUIRE_DEPLOY_STATUS: booleanWithDefault('OPERATIONS_REQUIRE_DEPLOY_STATUS', false),
  OPERATIONS_REQUIRE_BACKUP_STATUS: booleanWithDefault('OPERATIONS_REQUIRE_BACKUP_STATUS', false),
  OPERATIONS_REQUIRE_RESTORE_STATUS: booleanWithDefault('OPERATIONS_REQUIRE_RESTORE_STATUS', false),
  OPERATIONS_REQUIRE_OFFSITE_BACKUP_STATUS: booleanWithDefault('OPERATIONS_REQUIRE_OFFSITE_BACKUP_STATUS', false),
  OPERATIONS_REQUIRE_RESTRICTED_DB_ROLE: booleanWithDefault('OPERATIONS_REQUIRE_RESTRICTED_DB_ROLE', false),
  OPERATIONS_BACKUP_MAX_AGE_HOURS: integerWithDefault('OPERATIONS_BACKUP_MAX_AGE_HOURS', 26, { min: 1 }),
  OPERATIONS_RESTORE_MAX_AGE_DAYS: integerWithDefault('OPERATIONS_RESTORE_MAX_AGE_DAYS', 30, { min: 1 }),
  OPERATIONS_OFFSITE_BACKUP_MAX_AGE_HOURS: integerWithDefault('OPERATIONS_OFFSITE_BACKUP_MAX_AGE_HOURS', 26, { min: 1 }),
  OPERATIONS_ALERT_JOB_ENABLED: booleanWithDefault('OPERATIONS_ALERT_JOB_ENABLED', false),
  OPERATIONS_ALERT_INTERVAL_MS: integerWithDefault('OPERATIONS_ALERT_INTERVAL_MS', 60 * 60 * 1000, { min: 60_000 }),
  OPERATIONS_ALERT_WEBHOOK_URL: stringWithDefault(''),
  OPERATIONS_ALERT_EMAILS: stringWithDefault(''),
  OPERATIONS_ALERT_EMAIL_THROTTLE_MINUTES: integerWithDefault('OPERATIONS_ALERT_EMAIL_THROTTLE_MINUTES', 30, { min: 1 }),
  OPERATIONS_ALERT_REPEAT_HOURS: integerWithDefault('OPERATIONS_ALERT_REPEAT_HOURS', 6, { min: 1 }),
  ERROR_TRACKING_WEBHOOK_URL: stringWithDefault(''),
  ERROR_TRACKING_PROVIDER: stringWithDefault('webhook'),
  COMMERCIAL_IMPORT_TOKEN: stringWithDefault(''),
  COMERCIALAPP_SERVICE_TOKEN: stringWithDefault(''),
  // Leitura das propostas na pasta do projeto no SharePoint: app Microsoft próprio (Sites.Selected,
  // leitura), separado do app de e-mail (MICROSOFT_*). A pasta vem do PrismaCRM (chave reader).
  SHAREPOINT_TENANT_ID: stringWithDefault(''),
  SHAREPOINT_CLIENT_ID: stringWithDefault(''),
  SHAREPOINT_CLIENT_SECRET: stringWithDefault(''),
  PRISMACRM_FILTROAPP_URL: stringWithDefault(''),
  PRISMACRM_FILTROAPP_TOKEN: stringWithDefault(''),
  COMERCIALAPP_API_URL: stringWithDefault(''),
  APP_ENV: z.enum(['', 'development', 'test', 'staging', 'production']).default(''),
  COMERCIALAPP_ALLOW_STAGING_HTTP: booleanWithDefault('COMERCIALAPP_ALLOW_STAGING_HTTP', false),
  COMERCIALAPP_ADDITIONAL_CONTRACT: z.enum(['', '3']).default(''),
  PROJECT_INTAKE_WEBHOOK_TOKEN: stringWithDefault(''),
  // Data de desligamento do caminho antigo do webhook (/api/webhooks/projects), enviada no
  // cabeçalho Sunset. Vazio até o PrismaCRM migrar para /v1 (D5: +60 dias depois).
  PROJECT_WEBHOOK_LEGACY_SUNSET: z.preprocess(
    value => { const v = emptyToUndefined(value); return v === undefined ? undefined : String(v).trim(); },
    z.string().refine(v => !Number.isNaN(Date.parse(v)), {
      message: 'PROJECT_WEBHOOK_LEGACY_SUNSET deve ser uma data ISO (ex.: 2027-03-01).'
    }).optional()
  ),
  PONTOMAIS_API_TOKEN: stringWithDefault(''),
  OMIE_APP_KEY: stringWithDefault(''),
  OMIE_APP_SECRET: stringWithDefault(''),
  OMIE_SYNC_ENABLED: booleanWithDefault('OMIE_SYNC_ENABLED', false),
  OMIE_SYNC_INTERVAL_MINUTES: integerWithDefault('OMIE_SYNC_INTERVAL_MINUTES', 360, { min: 1 }),
  OMIE_SYNC_SINCE_DAYS: integerWithDefault('OMIE_SYNC_SINCE_DAYS', 7, { min: 1 })
}).passthrough().superRefine((value, ctx) => {
  const trustProxyConfigured = value.TRUST_PROXY !== undefined && String(value.TRUST_PROXY).trim() !== '';
  const trustProxy = parseTrustProxy(value.TRUST_PROXY);

  for (const check of [
    () => assertProductionTrustProxyConfigured({ nodeEnv: value.NODE_ENV, trustProxyConfigured, trustProxy }),
    () => assertProductionAllowedOriginConfigured({ nodeEnv: value.NODE_ENV, allowedOrigin: value.ALLOWED_ORIGIN }),
    () => assertProductionSignatureTokenSecretConfigured({
      nodeEnv: value.NODE_ENV,
      signatureTokenSecret: value.SIGNATURE_TOKEN_SECRET
    }),
    () => assertProductionSurveyTokenSecretConfigured({
      nodeEnv: value.NODE_ENV,
      surveyTokenSecret: value.SURVEY_TOKEN_SECRET
    }),
    () => assertProductionApiTokenHashKeyConfigured({
      nodeEnv: value.NODE_ENV,
      apiTokenHashKeyV1: value.API_TOKEN_HASH_KEY_V1
    })
  ]) {
    try {
      check();
    } catch (error) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: error instanceof Error ? error.message : String(error)
      });
    }
  }
});

function formatEnvIssues(error) {
  return error.issues
    .map(issue => {
      const pathName = issue.path.length ? issue.path.join('.') : 'ambiente';
      return `- ${pathName}: ${issue.message}`;
    })
    .join('\n');
}

export function loadEnv(source = process.env) {
  const result = rawEnvSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Configuração de ambiente inválida:\n${formatEnvIssues(result.error)}`);
  }

  const raw = result.data;
  const reportsDir = raw.REPORTS_DIR || raw.UPLOAD_DIR || path.resolve(process.cwd(), 'Relatórios');
  const trustProxyConfigured = raw.TRUST_PROXY !== undefined && String(raw.TRUST_PROXY).trim() !== '';
  const trustProxy = parseTrustProxy(raw.TRUST_PROXY);

  return {
    port: raw.PORT,
    databaseUrl: raw.DATABASE_URL,
    databaseConnectionLimit: raw.DATABASE_CONNECTION_LIMIT,
    databaseConnectTimeoutMs: raw.DATABASE_CONNECT_TIMEOUT_MS,
    databaseIdleTimeoutMs: raw.DATABASE_IDLE_TIMEOUT_MS,
    databaseStatementTimeoutMs: raw.DATABASE_STATEMENT_TIMEOUT_MS,
    databaseLockTimeoutMs: raw.DATABASE_LOCK_TIMEOUT_MS,
    databaseIdleTransactionTimeoutMs: raw.DATABASE_IDLE_TRANSACTION_TIMEOUT_MS,
    resourceListCacheTtlMs: raw.RESOURCE_LIST_CACHE_TTL_MS,
    dashboardCacheTtlMs: raw.DASHBOARD_CACHE_TTL_MS,
    assetsDir: raw.ASSETS_DIR,
    reportsDir,
    uploadDir: reportsDir,
    appUrl: raw.APP_URL,
    allowedOrigin: raw.ALLOWED_ORIGIN,
    allowedOrigins: parseOrigins(raw.ALLOWED_ORIGIN),
    trustProxy,
    trustProxyConfigured,
    smtpHost: raw.SMTP_HOST,
    smtpPort: raw.SMTP_PORT,
    smtpSecure: raw.SMTP_SECURE,
    smtpAuthMode: raw.SMTP_AUTH_MODE || (
      raw.MICROSOFT_TENANT_ID || raw.MICROSOFT_CLIENT_ID || raw.MICROSOFT_CLIENT_SECRET
        ? 'oauth2'
        : 'password'
    ),
    smtpUser: raw.SMTP_USER,
    smtpPass: raw.SMTP_PASS,
    smtpFrom: raw.SMTP_FROM,
    smtpTestDest: raw.SMTP_TEST_DEST,
    microsoftTenantId: raw.MICROSOFT_TENANT_ID,
    microsoftClientId: raw.MICROSOFT_CLIENT_ID,
    microsoftClientSecret: raw.MICROSOFT_CLIENT_SECRET,
    sendClientEmails: raw.SEND_CLIENT_EMAILS,
    // 2FA por e-mail: ligado por padrão só em produção (dev/test sem SMTP não travam o login).
    twoFactorEnforcement: raw.TWO_FACTOR_ENFORCEMENT || (raw.NODE_ENV === 'production' ? 'on' : 'off'),
    // Sessão do navegador (spec 041): cookie HttpOnly, prazo absoluto, "lembrar" e inatividade.
    sessionAbsoluteHours: raw.SESSION_ABSOLUTE_HOURS,
    sessionRememberDays: raw.SESSION_REMEMBER_DAYS,
    sessionIdleHours: raw.SESSION_IDLE_HOURS,
    sessionCookieSecure: raw.SESSION_COOKIE_SECURE ?? raw.NODE_ENV === 'production',
    // Fim da transição Bearer→cookie para o token de sessão (a API v1 não é afetada).
    // Produção: padrão 2026-12-20 (30 dias após a implantação); fora dela, sem prazo.
    sessionBearerBrowserUntil: bearerBrowserUntil(raw.SESSION_BEARER_BROWSER_UNTIL, raw.NODE_ENV),
    privacyNotificationEmail: raw.PRIVACY_NOTIFICATION_EMAIL || raw.LGPD_NOTIFICATION_EMAIL,
    zapsignApiToken: raw.ZAPSIGN_API_TOKEN,
    zapsignRefreshToken: raw.ZAPSIGN_REFRESH_TOKEN || raw.APSIGN_REFRESH_TOKEN,
    zapsignUsername: raw.ZAPSIGN_USERNAME || raw.ZAPSIGN_LOGIN || raw.ZAPSIGN_EMAIL,
    zapsignPassword: raw.ZAPSIGN_PASSWORD || raw.ZAPSIGN_SENHA,
    zapsignOrganizationId: raw.ZAPSIGN_ORGANIZATION_ID || raw.ZAPSIGN_ORG_ID,
    surveyTokenSecret: raw.SURVEY_TOKEN_SECRET,
    previousSurveyTokenSecrets: parseList(raw.SURVEY_TOKEN_SECRET_PREVIOUS),
    signatureTokenSecret: raw.SIGNATURE_TOKEN_SECRET,
    previousSignatureTokenSecrets: parseList(raw.SIGNATURE_TOKEN_SECRET_PREVIOUS),
    apiTokenHashKeys: { [raw.API_TOKEN_ACTIVE_KEY_VERSION]: raw.API_TOKEN_HASH_KEY_V1 },
    conectaRhApiUrl: raw.CONECTA_RH_API_URL,
    conectaRhReadToken: raw.CONECTA_RH_READ_TOKEN,
    conectaRhCompanyId: raw.CONECTA_RH_COMPANY_ID,
    conectaRhAlertAfterFailures: raw.CONECTA_RH_ALERT_AFTER_FAILURES,
    crmPlanningTenantId: raw.CRM_PLANNING_TENANT_ID,
    crmPlanningEnvironment: raw.CRM_PLANNING_ENVIRONMENT,
    apiTokenActiveKeyVersion: raw.API_TOKEN_ACTIVE_KEY_VERSION,
    apiTokenGlobalMaxPageSize: raw.API_TOKEN_GLOBAL_MAX_PAGE_SIZE,
    apiTokenDefaultRequestsPerMinute: raw.API_TOKEN_DEFAULT_REQUESTS_PER_MINUTE,
    apiTokenDefaultRequestsPerDay: raw.API_TOKEN_DEFAULT_REQUESTS_PER_DAY,
    apiTokenDefaultRowsPerDay: raw.API_TOKEN_DEFAULT_ROWS_PER_DAY,
    apiTokenCoarseIpRequestsPerMinute: raw.API_TOKEN_COARSE_IP_REQUESTS_PER_MINUTE,
    apiTokenLogRetentionDays: raw.API_TOKEN_LOG_RETENTION_DAYS,
    apiTokenMaxOverlapMinutes: raw.API_TOKEN_MAX_OVERLAP_MINUTES,
    assinaturasMaxPdfMb: raw.ASSINATURAS_MAX_PDF_MB,
    projectDocumentMaxMb: raw.PROJECT_DOCUMENT_MAX_MB,
    assinaturasMaxPages: raw.ASSINATURAS_MAX_PAGES,
    assinaturasMaxSigners: raw.ASSINATURAS_MAX_SIGNERS,
    assinaturasTokenMaxDays: raw.ASSINATURAS_TOKEN_MAX_DAYS,
    assinaturasDeletedRetentionDays: raw.ASSINATURAS_DELETED_RETENTION_DAYS,
    assinaturasPreviewScale: raw.ASSINATURAS_PREVIEW_SCALE,
    assinaturasPreviewConcurrency: raw.ASSINATURAS_PREVIEW_CONCURRENCY,
    dataRetentionJobEnabled: raw.DATA_RETENTION_JOB_ENABLED,
    collaboratorRetentionEnabled: raw.COLLABORATOR_RETENTION_ENABLED,
    surveyResponseRetentionEnabled: raw.SURVEY_RESPONSE_RETENTION_ENABLED,
    projectFileRetentionEnabled: raw.PROJECT_FILE_RETENTION_ENABLED,
    backgroundJobsInApi: raw.BACKGROUND_JOBS_IN_API,
    zapsignApiBaseUrl: raw.ZAPSIGN_API_BASE_URL,
    libreOfficeBinary: raw.LIBREOFFICE_BINARY,
    docxToPdfTimeoutMs: raw.DOCX_TO_PDF_TIMEOUT_MS,
    databookPython: raw.DATABOOK_PYTHON,
    databookTimeoutMs: raw.DATABOOK_TIMEOUT_MS,
    databookHunspell: raw.DATABOOK_HUNSPELL,
    databookHunspellDict: raw.DATABOOK_HUNSPELL_DICT,
    openaiApiKey: raw.OPENAI_API_KEY,
    openaiModel: raw.OPENAI_MODEL,
    openaiReasoningEffort: raw.OPENAI_REASONING_EFFORT,
    openaiTimeoutMs: raw.OPENAI_TIMEOUT_MS,
    openaiOcrModel: raw.OPENAI_OCR_MODEL,
    openaiOcrReasoningEffort: raw.OPENAI_OCR_REASONING_EFFORT,
    openaiDailyTokenBudget: raw.OPENAI_DAILY_TOKEN_BUDGET,
    openaiMonthlyTokenBudget: raw.OPENAI_MONTHLY_TOKEN_BUDGET,
    openaiUserDailyCalls: raw.OPENAI_USER_DAILY_CALLS,
    openaiBudgetAlertPercent: raw.OPENAI_BUDGET_ALERT_PERCENT,
    openaiUsdPerMillionTokens: raw.OPENAI_USD_PER_MILLION_TOKENS,
    googleMapsMode: raw.GOOGLE_MAPS_MODE,
    googleMapsApiKey: raw.GOOGLE_MAPS_API_KEY,
    googleMapsDailyCalls: raw.GOOGLE_MAPS_MAX_DIA,
    googleMapsDailySuggestions: raw.GOOGLE_MAPS_MAX_DIA_SUGESTOES,
    abuseWindowMs: raw.ABUSE_WINDOW_MINUTES * 60 * 1000,
    abuseLoginFailuresTotal: raw.ABUSE_LOGIN_FAILURES_TOTAL,
    abuseLoginFailuresPerIp: raw.ABUSE_LOGIN_FAILURES_PER_IP,
    abuseLoginFailuresPerAccount: raw.ABUSE_LOGIN_FAILURES_PER_ACCOUNT,
    abuseRateLimitHits: raw.ABUSE_RATE_LIMIT_HITS,
    abuseMonitorFlushMs: raw.ABUSE_MONITOR_FLUSH_MS,
    omieTimeoutMs: raw.OMIE_TIMEOUT_MS,
    zapsignTimeoutMs: raw.ZAPSIGN_TIMEOUT_MS,
    remoteImageTimeoutMs: raw.REMOTE_IMAGE_TIMEOUT_MS,
    healthDbTimeoutMs: raw.HEALTH_DB_TIMEOUT_MS,
    prismaSlowQueryMs: raw.PRISMA_SLOW_QUERY_MS,
    slowOperationLogMs: raw.SLOW_OPERATION_LOG_MS,
    httpPerformanceEnabled: raw.HTTP_PERFORMANCE_ENABLED,
    acompanhamentoReadCacheEnabled: raw.ACOMPANHAMENTO_READ_CACHE_ENABLED,
    acompanhamentoResponseCacheEnabled: raw.ACOMPANHAMENTO_RESPONSE_CACHE_ENABLED,
    acompanhamentoMonthlyCacheEnabled: raw.ACOMPANHAMENTO_MONTHLY_CACHE_ENABLED,
    acompanhamentoReferenceCacheEnabled: raw.ACOMPANHAMENTO_REFERENCE_CACHE_ENABLED,
    acompanhamentoProgressCacheEnabled: raw.ACOMPANHAMENTO_PROGRESS_CACHE_ENABLED,
    httpPerformanceWindowMs: raw.HTTP_PERFORMANCE_WINDOW_MS,
    httpPerformanceSampleMs: raw.HTTP_PERFORMANCE_SAMPLE_MS,
    operationsBackupStatusFile: raw.OPERATIONS_BACKUP_STATUS_FILE,
    operationsRestoreStatusFile: raw.OPERATIONS_RESTORE_STATUS_FILE,
    operationsOffsiteBackupStatusFile: raw.OPERATIONS_OFFSITE_BACKUP_STATUS_FILE,
    operationsDeployStatusFile: raw.OPERATIONS_DEPLOY_STATUS_FILE,
    operationsRequireDeployStatus: raw.OPERATIONS_REQUIRE_DEPLOY_STATUS,
    operationsRequireBackupStatus: raw.OPERATIONS_REQUIRE_BACKUP_STATUS,
    operationsRequireRestoreStatus: raw.OPERATIONS_REQUIRE_RESTORE_STATUS,
    operationsRequireOffsiteBackupStatus: raw.OPERATIONS_REQUIRE_OFFSITE_BACKUP_STATUS,
    operationsRequireRestrictedDbRole: raw.OPERATIONS_REQUIRE_RESTRICTED_DB_ROLE,
    operationsBackupMaxAgeHours: raw.OPERATIONS_BACKUP_MAX_AGE_HOURS,
    operationsRestoreMaxAgeDays: raw.OPERATIONS_RESTORE_MAX_AGE_DAYS,
    operationsOffsiteBackupMaxAgeHours: raw.OPERATIONS_OFFSITE_BACKUP_MAX_AGE_HOURS,
    operationsAlertJobEnabled: raw.OPERATIONS_ALERT_JOB_ENABLED,
    operationsAlertIntervalMs: raw.OPERATIONS_ALERT_INTERVAL_MS,
    operationsAlertWebhookUrl: raw.OPERATIONS_ALERT_WEBHOOK_URL,
    operationsAlertEmails: parseList(raw.OPERATIONS_ALERT_EMAILS).filter(item => item.includes('@')),
    operationsAlertEmailThrottleMs: raw.OPERATIONS_ALERT_EMAIL_THROTTLE_MINUTES * 60 * 1000,
    operationsAlertRepeatMs: raw.OPERATIONS_ALERT_REPEAT_HOURS * 60 * 60 * 1000,
    errorTrackingWebhookUrl: raw.ERROR_TRACKING_WEBHOOK_URL,
    errorTrackingProvider: raw.ERROR_TRACKING_PROVIDER,
    commercialImportToken: raw.COMMERCIAL_IMPORT_TOKEN,
    comercialAppServiceToken: raw.COMERCIALAPP_SERVICE_TOKEN,
    sharepointTenantId: raw.SHAREPOINT_TENANT_ID,
    sharepointClientId: raw.SHAREPOINT_CLIENT_ID,
    sharepointClientSecret: raw.SHAREPOINT_CLIENT_SECRET,
    prismaCrmFiltroappUrl: raw.PRISMACRM_FILTROAPP_URL,
    prismaCrmFiltroappToken: raw.PRISMACRM_FILTROAPP_TOKEN,
    comercialAppApiUrl: raw.COMERCIALAPP_API_URL,
    appEnv: raw.APP_ENV || raw.NODE_ENV,
    comercialAppAllowStagingHttp: raw.COMERCIALAPP_ALLOW_STAGING_HTTP,
    comercialAppAdditionalContract: raw.COMERCIALAPP_ADDITIONAL_CONTRACT,
    projectIntakeWebhookToken: raw.PROJECT_INTAKE_WEBHOOK_TOKEN,
    projectWebhookLegacySunset: raw.PROJECT_WEBHOOK_LEGACY_SUNSET ? new Date(raw.PROJECT_WEBHOOK_LEGACY_SUNSET) : null,
    pontomaisApiToken: raw.PONTOMAIS_API_TOKEN,
    omieAppKey: raw.OMIE_APP_KEY,
    omieAppSecret: raw.OMIE_APP_SECRET,
    omieSyncEnabled: raw.OMIE_SYNC_ENABLED,
    omieSyncIntervalMinutes: raw.OMIE_SYNC_INTERVAL_MINUTES,
    omieSyncSinceDays: raw.OMIE_SYNC_SINCE_DAYS,
    nodeEnv: raw.NODE_ENV
  };
}

const env = loadEnv();

export default env;
