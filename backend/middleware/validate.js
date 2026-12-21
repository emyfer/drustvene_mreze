/**
 * Tvornička funkcija koja prima objekt s validatorima po poljima i
 * vraća Express middleware. Polja mogu biti required, type, pattern, custom…
 *
 * Primjer:
 *   validate({
 *     email:    { required: true, type: 'email' },
 *     password: { required: true, minLength: 8 },
 *   })
 *
 * Drugi argument je izvor podataka: 'body' (zadano) ili 'query'.
 *
 * Podržana pravila:
 *   required, type ('email' | 'uuid' | 'string' | 'boolean' | 'datetime' | 'timezone' | 'intArray'),
 *   minLength, maxLength, pattern (+ patternMessage), isInt (+ min, max),
 *   oneOf, maxItems (za intArray),
 *   custom(value, data) -> string s porukom greške ili null.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidTimezone(value) {
  if (typeof value !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function isValidDate(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function validate(schema, source = "body") {
  return (req, res, next) => {
    const errors = [];
    const data = req[source] || {};

    for (const [field, rules] of Object.entries(schema)) {
      const value = data[field];
      const missing = value === undefined || value === null || value === "";
      const add = (message) => errors.push({ field, message });

      if (rules.required && missing) {
        add(`Polje "${field}" je obavezno.`);
        continue; // ostale provjere nema smisla raditi
      }

      if (missing) continue; // opcionalno polje nije prisutno — OK

      // Provjera tipa. Ako tip ne valja, ostala pravila se preskaču.
      let typeOk = true;
      switch (rules.type) {
        case "email":
          typeOk = typeof value === "string" && EMAIL_RE.test(value);
          if (!typeOk) add(`Polje "${field}" mora biti valjana e-mail adresa.`);
          break;
        case "uuid":
          typeOk = typeof value === "string" && UUID_RE.test(value);
          if (!typeOk) add(`Polje "${field}" mora biti valjani UUID.`);
          break;
        case "string":
          typeOk = typeof value === "string";
          if (!typeOk) add(`Polje "${field}" mora biti tekst.`);
          break;
        case "boolean":
          typeOk = typeof value === "boolean";
          if (!typeOk) add(`Polje "${field}" mora biti true ili false.`);
          break;
        case "datetime":
          typeOk = isValidDate(value);
          if (!typeOk)
            add(`Polje "${field}" mora biti valjani datum i vrijeme.`);
          break;
        case "timezone":
          typeOk = isValidTimezone(value);
          if (!typeOk)
            add(
              `Polje "${field}" mora biti valjana vremenska zona (npr. Europe/Zagreb).`,
            );
          break;
        case "intArray":
          typeOk =
            Array.isArray(value) &&
            value.every((n) => Number.isInteger(n) && n > 0);
          if (!typeOk) add(`Polje "${field}" mora biti popis cijelih brojeva.`);
          else if (rules.maxItems && value.length > rules.maxItems) {
            typeOk = false;
            add(
              `Polje "${field}" smije imati najviše ${rules.maxItems} stavki.`,
            );
          }
          break;
        default:
          break;
      }
      if (!typeOk) continue;

      // Pravila za tekst ne smiju se primjenjivati na objekte ili nizove
      const isText = typeof value === "string";
      if (
        (rules.minLength || rules.maxLength || rules.pattern) &&
        !isText &&
        rules.type !== "intArray"
      ) {
        add(`Polje "${field}" mora biti tekst.`);
        continue;
      }

      const len = isText
        ? rules.trim
          ? value.trim().length
          : value.length
        : 0;
      if (rules.minLength && isText && len < rules.minLength) {
        add(`Polje "${field}" mora imati najmanje ${rules.minLength} znakova.`);
      }

      if (rules.maxLength && isText && value.length > rules.maxLength) {
        add(`Polje "${field}" smije imati najviše ${rules.maxLength} znakova.`);
      }

      if (rules.pattern && isText && !rules.pattern.test(value)) {
        add(rules.patternMessage || `Polje "${field}" ima neispravni format.`);
      }

      if (rules.isInt) {
        const n =
          typeof value === "number" ||
          (typeof value === "string" && value.trim() !== "")
            ? Number(value)
            : NaN;
        const hasMin = rules.min !== undefined;
        const hasMax = rules.max !== undefined;
        if (
          !Number.isInteger(n) ||
          (hasMin && n < rules.min) ||
          (hasMax && n > rules.max)
        ) {
          let range = "";
          if (hasMin && hasMax) range = ` između ${rules.min} i ${rules.max}`;
          else if (hasMin) range = ` ≥ ${rules.min}`;
          else if (hasMax) range = ` ≤ ${rules.max}`;
          add(`Polje "${field}" mora biti cijeli broj${range}.`);
        }
      }

      if (rules.oneOf && !rules.oneOf.includes(value)) {
        add(
          `Polje "${field}" mora biti jedna od vrijednosti: ${rules.oneOf.join(", ")}.`,
        );
      }

      if (rules.custom) {
        const message = rules.custom(value, data);
        if (message) add(message);
      }
    }

    if (errors.length > 0) {
      return res.status(400).json({ error: "Greška validacije.", errors });
    }

    next();
  };
}

/**
 * Provjerava da su parametri rute u UUID formatu (npr. :id, :userId).
 * Koristi se kao router.param(...) kako bi neispravan ID dao 400, a ne grešku baze.
 */
const UUID_PARAMS = ["id", "userId", "invId", "commentId", "eventId", "subId"];

function uuidParams(router) {
  for (const name of UUID_PARAMS) {
    router.param(name, (req, res, next, value) => {
      if (!UUID_RE.test(value)) {
        return res.status(400).json({ error: "Neispravan identifikator." });
      }
      next();
    });
  }
}

module.exports = validate;
module.exports.uuidParams = uuidParams;
