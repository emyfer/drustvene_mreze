/**
 * Tvornička funkcija koja prima objekt s validatorima po poljima i
 * vraća Express middleware. Polja mogu biti required, type, pattern, custom…
 *
 * Primjer:
 *   validate({
 *     email:    { required: true, type: 'email' },
 *     password: { required: true, minLength: 8 },
 *   })
 */
function validate(schema) {
  return (req, res, next) => {
    const errors = [];
    const body = req.body;

    for (const [field, rules] of Object.entries(schema)) {
      const value = body[field];
      const missing = value === undefined || value === null || value === '';

      if (rules.required && missing) {
        errors.push({ field, message: `Polje "${field}" je obavezno.` });
        continue; // ostale provjere nema smisla raditi
      }

      if (missing) continue; // opcionalno polje nije prisutno — OK

      if (rules.type === 'email') {
        const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRe.test(value)) {
          errors.push({ field, message: `Polje "${field}" mora biti valjana e-mail adresa.` });
        }
      }

      if (rules.type === 'uuid') {
        const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if (!uuidRe.test(value)) {
          errors.push({ field, message: `Polje "${field}" mora biti valjani UUID.` });
        }
      }

      if (rules.minLength && typeof value === 'string' && value.length < rules.minLength) {
        errors.push({ field, message: `Polje "${field}" mora imati najmanje ${rules.minLength} znakova.` });
      }

      if (rules.maxLength && typeof value === 'string' && value.length > rules.maxLength) {
        errors.push({ field, message: `Polje "${field}" smije imati najviše ${rules.maxLength} znakova.` });
      }

      if (rules.pattern && !rules.pattern.test(value)) {
        errors.push({ field, message: rules.patternMessage || `Polje "${field}" ima neispravni format.` });
      }

      if (rules.isInt) {
        const n = Number(value);
        if (!Number.isInteger(n) || (rules.min !== undefined && n < rules.min)) {
          errors.push({ field, message: `Polje "${field}" mora biti cijeli broj${rules.min !== undefined ? ` ≥ ${rules.min}` : ''}.` });
        }
      }

      if (rules.oneOf && !rules.oneOf.includes(value)) {
        errors.push({ field, message: `Polje "${field}" mora biti jedna od vrijednosti: ${rules.oneOf.join(', ')}.` });
      }
    }

    if (errors.length > 0) {
      return res.status(400).json({ error: 'Greška validacije.', errors });
    }

    next();
  };
}

module.exports = validate;
