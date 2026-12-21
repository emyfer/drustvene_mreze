const crypto = require("crypto");

/**
 * Centralna obrada grešaka. Mora biti registrirana zadnja u Express lancu.
 *
 * Pravila:
 *  - Klijentu se nikad ne šalju err.detail, imena tablica/constrainta, SQL ni stack.
 *  - Poruke koje sami bacamo (err.status + vlastiti tekst) i naši trigger tekstovi
 *    se propuštaju. Greške biblioteka i baze mapiraju se u fiksne poruke.
 *  - Svaki zahtjev ima requestId (zaglavlje X-Request-Id). U 5xx odgovoru se vraća
 *    korisniku, a u logu stoji uz tehničke podatke, pa se greška može pronaći.
 */

// Poruke za duplikate, po imenu constrainta (PostgreSQL ga ne šalje klijentu).
const UNIQUE_MESSAGES = {
  users_email_key: "Račun s tom e-mail adresom već postoji.",
  users_username_key: "Korisničko ime je već zauzeto.",
  users_google_id_key: "Taj Google račun već je povezan s drugim korisnikom.",
  group_members_pkey: "Korisnik je već član grupe.",
  group_invitations_one_pending: "Poziv za tog korisnika već čeka odgovor.",
  event_votes_pkey: "Glas je već zabilježen.",
  tags_name_key: "Taj tag već postoji.",
  event_tags_pkey: "Događaj već ima taj tag.",
  user_interests_pkey: "Taj interes je već dodan.",
  push_subscriptions_endpoint_key: "Ova pretplata na obavijesti već postoji.",
  notifications_dedupe_uq: "Ta obavijest već postoji.",
};

// Poruke za CHECK constrainte tablica (prefiks imena).
const CHECK_MESSAGES = [
  [
    /^events_min_participants_check/,
    "Minimalan broj sudionika mora biti barem 1.",
  ],
  [/^events_price_cents_check/, "Cijena mora biti veća od nule."],
  [/^events_check/, "Kraj događaja mora biti nakon početka."],
];

// Opće poruke za HTTP statuse koje generiraju biblioteke (npr. body-parser).
const STATUS_MESSAGES = {
  400: "Neispravan zahtjev.",
  401: "Potrebna je prijava.",
  403: "Nemaš ovlasti za ovu radnju.",
  404: "Resurs nije pronađen.",
  405: "Metoda nije dopuštena.",
  409: "Zahtjev je u sukobu s trenutnim stanjem.",
  413: "Zahtjev je prevelik.",
  415: "Nepodržani format zahtjeva.",
  422: "Podaci nisu valjani.",
  429: "Previše zahtjeva, pokušaj ponovno kasnije.",
};

const NETWORK_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EPIPE",
  "EAI_AGAIN",
]);
const DB_UNAVAILABLE_MESSAGES = [
  /timeout exceeded when trying to connect/i, // pool: nema slobodne veze
  /connection terminated/i,
  /connection (is )?closed/i,
  /terminating connection/i,
];

function isDbUnavailable(err) {
  const code = typeof err.code === "string" ? err.code : "";
  if (NETWORK_CODES.has(code)) return true;
  // 08 = connection exception, 53 = insufficient resources (npr. 53300 too_many_connections),
  // 57P01-57P03 = admin shutdown / crash shutdown / cannot connect now
  if (
    code.startsWith("08") ||
    code.startsWith("53") ||
    /^57P0[123]$/.test(code)
  )
    return true;
  if (err.name === "AggregateError" && Array.isArray(err.errors)) {
    return err.errors.some(isDbUnavailable);
  }
  return DB_UNAVAILABLE_MESSAGES.some((re) => re.test(err.message || ""));
}

/** 404 za sve što nijedna ruta nije obradila (umjesto Expressovog HTML-a). */
function notFound(req, res) {
  res.status(404).json({ error: "Traženi resurs ne postoji." });
}

/** Dodaje req.id i zaglavlje X-Request-Id. Registrirati prije ruta. */
function requestId(req, res, next) {
  req.id = crypto.randomUUID();
  res.setHeader("X-Request-Id", req.id);
  next();
}

/** Zapis u log bez tijela zahtjeva, parametara upita i err.detail. */
function logError(err, req) {
  const info = {
    requestId: req.id,
    method: req.method,
    route: req.route?.path
      ? `${req.baseUrl}${req.route.path}`
      : req.baseUrl || req.path,
    status: err.status,
    code: err.code,
    constraint: err.constraint,
    message: err.message,
  };
  // Stack samo za greške koje nisu iz baze (kod njih je poruka dovoljna).
  if (!err.code) info.stack = err.stack;
  console.error("[error]", JSON.stringify(info));
}

function errorHandler(err, req, res, next) {
  // eslint-disable-line no-unused-vars
  if (res.headersSent) return next(err);

  // Greške body-parsera (neispravan JSON, prevelik zahtjev). Poruka parsera se ne šalje.
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Neispravan format zahtjeva." });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: STATUS_MESSAGES[413] });
  }

  // Greške koje sami bacamo (new Error(...) + status). Ostale s tipom su iz biblioteka.
  if (err.status && err.status >= 400 && err.status < 500) {
    const own = !err.type && !err.code;
    return res.status(err.status).json({
      error: own
        ? err.message
        : STATUS_MESSAGES[err.status] || "Neispravan zahtjev.",
    });
  }

  // PostgreSQL greške. Nikad se ne vraća err.detail ni sirovi err.message baze.
  switch (err.code) {
    case "23505": // unique_violation
      return res.status(409).json({
        error: UNIQUE_MESSAGES[err.constraint] || "Takav zapis već postoji.",
      });
    case "23503": // foreign_key_violation
      return res
        .status(409)
        .json({
          error: "Povezani zapis ne postoji ili se više ne može mijenjati.",
        });
    case "23514": // check_violation
      // Naši triggeri nemaju constraint: njihov tekst je pisan za korisnika.
      if (!err.constraint) return res.status(422).json({ error: err.message });
      return res.status(422).json({
        error:
          CHECK_MESSAGES.find(([re]) => re.test(err.constraint))?.[1] ||
          "Podaci nisu valjani.",
      });
    case "P0001": // RAISE EXCEPTION iz naših funkcija
      return res.status(422).json({ error: err.message });
    case "22P02": // invalid_text_representation (npr. UUID ili enum koji ne valja)
      return res
        .status(400)
        .json({ error: "Neispravna vrijednost u zahtjevu." });
    case "22007": // invalid_datetime_format
    case "22008": // datetime_field_overflow
      return res.status(400).json({ error: "Neispravan datum ili vrijeme." });
    case "22003": // numeric_value_out_of_range
      return res
        .status(400)
        .json({ error: "Broj je izvan dopuštenog raspona." });
    case "22001": // string_data_right_truncation
      return res.status(400).json({ error: "Uneseni tekst je predug." });
    case "22023": // invalid_parameter_value (npr. nepoznata vremenska zona)
      return res
        .status(400)
        .json({ error: "Neispravna vrijednost u zahtjevu." });
    case "23502": // not_null_violation
      return res.status(400).json({ error: "Obavezni podatak nedostaje." });
    default:
      break;
  }

  // Baza ili veza nedostupna: privremena greška, korisnik može pokušati ponovno.
  if (isDbUnavailable(err)) {
    logError(err, req);
    res.set("Retry-After", "10");
    return res.status(503).json({
      error:
        "Usluga je trenutno nedostupna. Pokušaj ponovno za nekoliko trenutaka.",
      requestId: req.id,
    });
  }

  // Sve ostalo je 5xx: log s requestId, klijentu samo opća poruka.
  logError(err, req);
  res.status(500).json({
    error: "Došlo je do greške na poslužitelju. Pokušaj ponovno kasnije.",
    requestId: req.id,
  });
}

module.exports = errorHandler;
module.exports.requestId = requestId;
module.exports.notFound = notFound;
module.exports.isDbUnavailable = isDbUnavailable;
