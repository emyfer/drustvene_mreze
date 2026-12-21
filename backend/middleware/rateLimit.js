const { rateLimit } = require("express-rate-limit");

/**
 * Ograničenja broja zahtjeva (po IP adresi). Odgovor je 429 s porukom i
 * zaglavljem Retry-After, u istom obliku kao ostale greške: { error }.
 */
function limiter({ windowMs, limit, message, skipSuccessfulRequests = false }) {
  return rateLimit({
    windowMs,
    limit,
    skipSuccessfulRequests,
    standardHeaders: "draft-7", // RateLimit-* zaglavlja, Retry-After
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({ error: message });
    },
  });
}

const MIN = 60 * 1000;

// Prijava: pogrešni pokušaji se broje, uspješni ne.
const loginLimiter = limiter({
  windowMs: 15 * MIN,
  limit: 10,
  skipSuccessfulRequests: true,
  message:
    "Previše neuspjelih pokušaja prijave. Pokušaj ponovno za nekoliko minuta.",
});

const registerLimiter = limiter({
  windowMs: 60 * MIN,
  limit: 10,
  message: "Previše pokušaja registracije. Pokušaj ponovno kasnije.",
});

// Promjena lozinke traži trenutnu lozinku, pa se ograničava kao i prijava.
const passwordLimiter = limiter({
  windowMs: 15 * MIN,
  limit: 10,
  skipSuccessfulRequests: true,
  message:
    "Previše neuspjelih pokušaja promjene lozinke. Pokušaj ponovno za nekoliko minuta.",
});

// Metrike: pogrešni pokušaji ključa se broje, uspješni ne.
const metricsLimiter = limiter({
  windowMs: 15 * MIN,
  limit: 10,
  skipSuccessfulRequests: true,
  message: "Previše neuspjelih pokušaja. Pokušaj ponovno za nekoliko minuta.",
});

// Opća zaštita cijelog API-ja od zasipanja zahtjevima.
const apiLimiter = limiter({
  windowMs: MIN,
  limit: 300,
  message: "Previše zahtjeva. Pričekaj trenutak i pokušaj ponovno.",
});

module.exports = {
  loginLimiter,
  registerLimiter,
  passwordLimiter,
  metricsLimiter,
  apiLimiter,
};
