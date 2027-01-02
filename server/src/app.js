import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { requestId } from './middleware/requestId.js';
import { resolveTenant } from './middleware/tenantResolver.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { tenantRoutes } from './modules/tenant/tenant.routes.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { platformRoutes } from './modules/platform/platform.routes.js';
import { officeLoginRoutes } from './modules/officeLogins/officeLogins.routes.js';
import { publicRoutes } from './modules/public/public.routes.js';
import { admissionRoutes } from './modules/admissions/admissions.routes.js';
import { settingsRoutes } from './modules/settings/settings.routes.js';
import { academicRoutes } from './modules/academics/academics.routes.js';
import { staffRoutes } from './modules/staff/staff.routes.js';
import { transportRouter } from './modules/transport/transport.js';
import { certificateRoutes, recycleBinRoutes, studentRoutes } from './modules/students/students.routes.js';
import { accessRoutes } from './modules/access/access.routes.js';
import { promotionRoutes } from './modules/students/promotion.routes.js';
import { feeRoutes } from './modules/fees/fees.routes.js';
import { reportRoutes } from './modules/reports/reports.routes.js';
import { paymentRoutes, publicReceiptRoutes, receiptRoutes } from './modules/payments/payments.routes.js';
import { attendanceRoutes, holidayRoutes } from './modules/academics/attendance.routes.js';
import { conductRoutes, homeworkRoutes, portalAcademicRoutes, teacherPortalRoutes } from './modules/academics/homework.routes.js';
import { substitutionRoutes, timetableRoutes } from './modules/academics/timetable.routes.js';
import { examRoutes, gradingRoutes } from './modules/academics/exams.routes.js';
import { onlinePaymentRoutes, portalRoutes } from './modules/payments/portal.routes.js';
import { integrationRoutes, razorpayOAuthCallbackRoutes, webhookRoutes } from './modules/integrations/integrations.routes.js';

/** Allows configured origins plus `<base>` / `<slug>.<base>` (https only in production). */
export function buildOriginChecker({ origins, baseDomain, isProduction }) {
  const explicit = new Set(origins);
  return (origin) => {
    if (!origin) return true;
    if (explicit.has(origin)) return true;
    let url;
    try {
      url = new URL(origin);
    } catch {
      return false;
    }
    if (isProduction && url.protocol !== 'https:') return false;
    if (!['http:', 'https:'].includes(url.protocol)) return false;
    const host = url.hostname.toLowerCase();
    if (host === baseDomain) return true;
    const suffix = `.${baseDomain}`;
    return host.endsWith(suffix) && !host.slice(0, -suffix.length).includes('.');
  };
}

export function createApp(ctx) {
  const { config, logger } = ctx;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(requestId());
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      autoLogging: { ignore: (req) => req.url.startsWith('/api/v1/health') },
    })
  );
  app.use(helmet());

  const isAllowedOrigin = buildOriginChecker({
    origins: config.cors.origins,
    baseDomain: config.tenancy.baseDomain,
    isProduction: config.isProduction,
  });
  app.use(
    cors({
      credentials: true,
      origin: (origin, cb) => (isAllowedOrigin(origin) ? cb(null, true) : cb(new Error('CORS_ORIGIN_DENIED'))),
    })
  );
  // Webhook signatures are computed over the exact bytes Razorpay sent, so keep them for that route.
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        if (req.originalUrl.startsWith('/api/v1/webhooks/')) req.rawBody = buf;
      },
    })
  );
  app.use(cookieParser());

  const api = express.Router();
  api.use('/health', healthRoutes({ platformConnection: ctx.platformConnection, redis: ctx.redis }));
  api.use('/platform', platformRoutes(ctx));
  // Gateway webhooks carry no school host: the school comes from the verified account id.
  api.use('/webhooks', webhookRoutes(ctx));
  // Razorpay sends the school owner back here; the school comes from the signed state, not from the host.
  api.use('/integrations/razorpay/callback', razorpayOAuthCallbackRoutes(ctx));

  const tenantScoped = express.Router();
  tenantScoped.use(
    resolveTenant({
      directory: ctx.directory,
      connections: ctx.connections,
      baseDomain: config.tenancy.baseDomain,
      allowTenantHeader: config.tenancy.allowTenantHeader,
    })
  );
  tenantScoped.use('/tenant', tenantRoutes());
  tenantScoped.use('/auth', authRoutes(ctx));
  tenantScoped.use('/office-logins', officeLoginRoutes(ctx));
  tenantScoped.use('/public/receipts', publicReceiptRoutes(ctx));
  tenantScoped.use('/public', publicRoutes(ctx));
  tenantScoped.use('/admissions', admissionRoutes(ctx));
  tenantScoped.use('/staff', staffRoutes(ctx));
  tenantScoped.use('/transport', transportRouter(ctx));
  tenantScoped.use('/students', studentRoutes(ctx));
  tenantScoped.use('/access', accessRoutes(ctx));
  tenantScoped.use('/promotions', promotionRoutes(ctx));
  tenantScoped.use('/certificates', certificateRoutes(ctx));
  tenantScoped.use('/recycle-bin', recycleBinRoutes(ctx));
  tenantScoped.use('/fees', feeRoutes(ctx));
  tenantScoped.use('/holidays', holidayRoutes(ctx));
  tenantScoped.use('/attendance', attendanceRoutes(ctx));
  tenantScoped.use('/exams', examRoutes(ctx));
  tenantScoped.use('/timetable', timetableRoutes(ctx));
  tenantScoped.use('/substitutions', substitutionRoutes(ctx));
  tenantScoped.use('/homework', homeworkRoutes(ctx));
  tenantScoped.use('/conduct', conductRoutes(ctx));
  tenantScoped.use('/portal/academics', portalAcademicRoutes(ctx));
  tenantScoped.use('/portal/teacher', teacherPortalRoutes(ctx));
  tenantScoped.use('/integrations', integrationRoutes(ctx));
  tenantScoped.use('/payments/online', onlinePaymentRoutes(ctx));
  tenantScoped.use('/portal', portalRoutes(ctx));
  tenantScoped.use('/payments', paymentRoutes(ctx));
  tenantScoped.use('/reports', reportRoutes(ctx));
  tenantScoped.use('/receipts', receiptRoutes(ctx));
  tenantScoped.use(academicRoutes(ctx));
  tenantScoped.use('/settings/grading', gradingRoutes(ctx));
  tenantScoped.use('/settings', settingsRoutes(ctx));
  api.use(tenantScoped);

  app.use('/api/v1', api);
  app.use(notFoundHandler());
  app.use(errorHandler({ logger, isProduction: config.isProduction }));

  return app;
}
