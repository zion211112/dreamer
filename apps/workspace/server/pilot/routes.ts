import { Router, type NextFunction, type Request, type Response } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import type Database from 'better-sqlite3';
import { ServiceError } from './domain.js';
import { communityFeed, communityGraph, PilotService } from './service.js';
import {
  clearSessionCookie,
  isSameOrigin,
  readCookie,
  SESSION_COOKIE,
  setSessionCookie,
} from './security.js';

type Db = Database.Database;

interface PilotRequest extends Request {
  pilot?: {
    service: PilotService;
    personId: string;
    csrfToken: string;
    isOperator: boolean;
  };
}

function secureCookies(): boolean {
  return process.env.NODE_ENV === 'production';
}

function clientKey(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function isLoopback(req: Request): boolean {
  const addr = req.socket.remoteAddress || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function safeEqual(a: string, b: string): boolean {
  const left = createHash('sha256').update(a).digest();
  const right = createHash('sha256').update(b).digest();
  return timingSafeEqual(left, right);
}

function handle(res: Response, err: unknown): void {
  if (err instanceof ServiceError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  console.error('[pilot] unhandled', err);
  res.status(500).json({ error: 'Internal pilot service error', code: 'INTERNAL_ERROR' });
}

export function createPilotRouter(db: Db): Router {
  const router = Router();
  const service = new PilotService(db);

  // Resolve the session on every request. Identity is never read from the body
  // or query string.
  router.use((req: PilotRequest, res, next) => {
    try {
      const token = readCookie(req, SESSION_COOKIE);
      const session = service.resolveSession(token, String(req.headers['user-agent'] ?? ''));
      if (session) {
        req.pilot = {
          service,
          personId: session.person.id,
          csrfToken: session.csrfToken,
          isOperator: session.isOperator,
        };
        if (req.method === 'GET') {
          res.setHeader('Cache-Control', 'no-store');
        }
      }
      next();
    } catch (err) {
      handle(res, err);
    }
  });

  const requireSession = (req: PilotRequest): NonNullable<PilotRequest['pilot']> => {
    if (!req.pilot) throw new ServiceError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    return req.pilot;
  };

  // CSRF: every unsafe request needs same-origin plus the per-session token.
  router.use((req: PilotRequest, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (!isSameOrigin(req)) {
      res.status(403).json({ error: 'Cross-origin request refused.', code: 'CSRF_ORIGIN' });
      return;
    }
    const open =
      req.path === '/auth/login' || req.path === '/auth/register' || req.path === '/auth/bootstrap' || req.path === '/auth/guest';
    if (open) return next();
    const pilot = req.pilot;
    if (!pilot) {
      res.status(401).json({ error: 'Sign in to continue.', code: 'UNAUTHENTICATED' });
      return;
    }
    const supplied = String(req.headers['x-csrf-token'] ?? '');
    if (!supplied || !safeEqual(supplied, pilot.csrfToken)) {
      res.status(403).json({ error: 'CSRF token missing or invalid.', code: 'CSRF_TOKEN' });
      return;
    }
    next();
  });

  const auth = (req: PilotRequest): PilotService => requireSession(req).service;

  router.get('/meta', (_req, res) => {
    res.json({
      service: 'apt-labs-pilot',
      demoData: process.env.PILOT_DEMO_MODE === '1',
      environment: process.env.NODE_ENV || 'development',
      bootstrapRequired: service.personCount() === 0,
    });
  });

  // ---------------- AUTH ----------------

  router.post('/auth/bootstrap', (req, res) => {
    try {
      const expected = process.env.PILOT_BOOTSTRAP_TOKEN?.trim();
      const supplied = String(req.body?.token ?? '');
      const tokenOk = expected ? supplied.length > 0 && safeEqual(supplied, expected) : false;
      const allowWithoutToken =
        !expected && (isLoopback(req) || (process.env.NODE_ENV || 'development') !== 'production');
      if (!tokenOk && !allowWithoutToken) {
        throw new ServiceError(
          403,
          'BOOTSTRAP_TOKEN_REQUIRED',
          'This deployment requires PILOT_BOOTSTRAP_TOKEN to create the first administrator.'
        );
      }
      const bundle = service.bootstrapAdmin(
        {
          email: req.body?.email,
          password: req.body?.password,
          displayName: req.body?.displayName,
        },
        true
      );
      setSessionCookie(res, bundle.token, secureCookies());
      res.status(201).json(cookiePayload(bundle));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/auth/register', (req, res) => {
    try {
      const bundle = service.register({
        email: req.body?.email,
        password: req.body?.password,
        displayName: req.body?.displayName,
      });
      setSessionCookie(res, bundle.token, secureCookies());
      res.status(201).json(cookiePayload(bundle));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/auth/login', (req, res) => {
    try {
      const bundle = service.login(
        {
          email: req.body?.email,
          password: req.body?.password,
          userAgent: String(req.headers['user-agent'] ?? ''),
        },
        clientKey(req)
      );
      setSessionCookie(res, bundle.token, secureCookies());
      res.json(cookiePayload(bundle));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/auth/guest', (req, res) => {
    try {
      const bundle = service.guest(String(req.headers['user-agent'] ?? ''));
      setSessionCookie(res, bundle.token, secureCookies());
      res.status(201).json(cookiePayload(bundle));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/auth/logout', (req, res) => {
    try {
      service.logout(readCookie(req, SESSION_COOKIE));
      res.setHeader('Set-Cookie', clearSessionCookie(secureCookies()));
      res.json({ ok: true });
    } catch (err) {
      handle(res, err);
    }
  });

  router.get('/auth/session', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      const token = readCookie(req, SESSION_COOKIE);
      const session = service.resolveSession(token, String(req.headers['user-agent'] ?? ''));
      if (!session) throw new ServiceError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
      setSessionCookie(res, session.token, secureCookies());
      res.json(cookiePayload(session));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/auth/password', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      service.changePassword(pilot.personId, req.body?.currentPassword, req.body?.nextPassword);
      res.setHeader('Set-Cookie', clearSessionCookie(secureCookies()));
      res.json({ ok: true, signedOut: true });
    } catch (err) {
      handle(res, err);
    }
  });

  // ---------------- ORGANISATIONS ----------------

  router.get('/organisations/directory', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(service.searchOrganisations(pilot.personId, String(req.query.q ?? '')));
    } catch (err) {
      handle(res, err);
    }
  });

  router.get('/organisations', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(service.listOrganisations(pilot.personId));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/organisations', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.status(201).json(
        service.createOrganisation(pilot.personId, {
          name: req.body?.name,
          kind: req.body?.kind,
          jurisdiction: req.body?.jurisdiction,
        })
      );
    } catch (err) {
      handle(res, err);
    }
  });

  router.get('/organisations/:id', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(service.getOrganisation(pilot.personId, String(req.params.id)));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/organisations/:id/invitations', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.status(201).json(
        service.invite(pilot.personId, String(req.params.id), {
          email: req.body?.email,
          role: req.body?.role,
          undertakingId: req.body?.undertakingId,
          targetOrganisationId: req.body?.targetOrganisationId,
          expiresInHours: req.body?.expiresInHours,
          note: req.body?.note,
        })
      );
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/organisations/:id/invitations/:invitationId/revoke', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      service.revokeInvitation(pilot.personId, String(req.params.invitationId));
      res.json({ ok: true });
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/organisations/:id/members/:membershipId/suspend', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      service.suspendMembership(
        pilot.personId,
        String(req.params.id),
        String(req.params.membershipId),
        req.body?.suspend !== false
      );
      res.json({ ok: true });
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/organisations/:id/assets', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.status(201).json(service.createAsset(pilot.personId, String(req.params.id), req.body ?? {}));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/organisations/:id/assets/:assetId/allocate', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(
        service.allocateAsset(
          pilot.personId,
          String(req.params.id),
          String(req.params.assetId),
          req.body ?? {}
        )
      );
    } catch (err) {
      handle(res, err);
    }
  });

  // ---------------- INVITATIONS ----------------

  router.get('/invitations/preview', (req, res) => {
    try {
      const token = String(req.query.token ?? '');
      if (!token) throw new ServiceError(400, 'VALIDATION_ERROR', 'Invitation token is required.');
      res.json(service.invitationPreview(token));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/invitations/accept', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(service.acceptInvitation(pilot.personId, String(req.body?.token ?? '')));
    } catch (err) {
      handle(res, err);
    }
  });

  // ---------------- UNDERTAKINGS ----------------

  router.get('/undertakings', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(
        service.listUndertakings(pilot.personId, {
          lifecycle: req.query.lifecycle ? String(req.query.lifecycle) : undefined,
          domain: req.query.domain ? String(req.query.domain) : undefined,
          q: req.query.q ? String(req.query.q) : undefined,
        })
      );
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/undertakings', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.status(201).json(service.createUndertaking(pilot.personId, req.body ?? {}));
    } catch (err) {
      handle(res, err);
    }
  });

  router.get('/undertakings/:id', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(service.getUndertaking(pilot.personId, String(req.params.id)));
    } catch (err) {
      handle(res, err);
    }
  });

  router.patch('/undertakings/:id', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(service.updateUndertaking(pilot.personId, String(req.params.id), req.body ?? {}));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/undertakings/:id/transition', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(service.transitionUndertaking(pilot.personId, String(req.params.id), req.body ?? {}));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/undertakings/:id/participants', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(service.addParticipant(pilot.personId, String(req.params.id), req.body ?? {}));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/undertakings/:id/commitments', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.status(201).json(service.createCommitment(pilot.personId, String(req.params.id), req.body ?? {}));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/undertakings/:id/work-items', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.status(201).json(service.createWorkItem(pilot.personId, String(req.params.id), req.body ?? {}));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/undertakings/:id/evidence', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.status(201).json(service.submitEvidence(pilot.personId, String(req.params.id), req.body ?? {}));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/commitments/:id/transition', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(service.transitionCommitment(pilot.personId, String(req.params.id), req.body ?? {}));
    } catch (err) {
      handle(res, err);
    }
  });

  router.patch('/work-items/:id', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(service.updateWorkItem(pilot.personId, String(req.params.id), req.body ?? {}));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/work-items/:id/transition', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(service.transitionWorkItem(pilot.personId, String(req.params.id), req.body ?? {}));
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/work-items/:id/dependencies', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(
        service.addWorkDependency(pilot.personId, String(req.params.id), String(req.body?.dependsOnWorkItemId ?? ''))
      );
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/evidence/:id/review', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(service.reviewEvidence(pilot.personId, String(req.params.id), req.body ?? {}));
    } catch (err) {
      handle(res, err);
    }
  });

  // ---------------- OPERATIONAL READ MODELS ----------------

  router.get('/today', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      const items = service.todayQueue(pilot.personId);
      res.json({
        items,
        counts: {
          critical: items.filter((i) => i.severity === 'critical').length,
          attention: items.filter((i) => i.severity === 'attention').length,
          info: items.filter((i) => i.severity === 'info').length,
        },
      });
    } catch (err) {
      handle(res, err);
    }
  });

  router.get('/intelligence', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(service.intelligenceSummary(pilot.personId));
    } catch (err) {
      handle(res, err);
    }
  });

  router.get('/events', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(
        service.listEvents(
          pilot.personId,
          req.query.undertakingId ? String(req.query.undertakingId) : undefined,
          req.query.limit ? Number(req.query.limit) : 100
        )
      );
    } catch (err) {
      handle(res, err);
    }
  });

  router.get('/knowledge', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.json(
        service.listKnowledge(pilot.personId, req.query.organisationId ? String(req.query.organisationId) : undefined)
      );
    } catch (err) {
      handle(res, err);
    }
  });

  router.post('/knowledge', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      res.status(201).json(service.createKnowledge(pilot.personId, req.body ?? {}));
    } catch (err) {
      handle(res, err);
    }
  });

  // ---------------- COMMUNITY (session-scoped discovery) ----------------

  router.get('/community/graph', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      const requested = req.query.maxNodes ? Number(req.query.maxNodes) : undefined;
      res.json(communityGraph(db, pilot.personId, { maxNodes: requested }));
    } catch (err) {
      handle(res, err);
    }
  });

  router.get('/community', (req: PilotRequest, res) => {
    try {
      const pilot = requireSession(req);
      const tab = req.query.tab ? String(req.query.tab) : 'opportunities';
      if (tab !== 'opportunities' && tab !== 'people' && tab !== 'knowledge') {
        throw new ServiceError(400, 'VALIDATION_ERROR', 'tab must be one of: opportunities, people, knowledge.');
      }
      res.json(communityFeed(db, pilot.personId, tab as 'opportunities' | 'people' | 'knowledge'));
    } catch (err) {
      handle(res, err);
    }
  });

  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    handle(res, err);
  });

  return router;
}

function cookiePayload(bundle: {
  person: unknown;
  memberships: unknown;
  csrfToken: string;
  expiresAt: string;
  isOperator: boolean;
}) {
  return {
    person: bundle.person,
    memberships: bundle.memberships,
    csrfToken: bundle.csrfToken,
    expiresAt: bundle.expiresAt,
    isOperator: bundle.isOperator,
  };
}

export { PilotService };
