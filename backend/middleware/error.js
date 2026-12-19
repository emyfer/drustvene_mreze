/**
 * Centralni error handler — mora biti registriran zadnji u Express lancu.
 * Mapira PostgreSQL error kodove i custom greške u HTTP odgovore.
 */
function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  // Greške koje sami bacamo s .status
  if (err.status) {
    return res.status(err.status).json({ error: err.message });
  }

  // PostgreSQL greške
  if (err.code) {
    switch (err.code) {
      case '23505': // unique_violation
        return res.status(409).json({ error: 'Zapis već postoji.', detail: err.detail });
      case '23503': // foreign_key_violation
        return res.status(409).json({ error: 'Referencirani zapis ne postoji.', detail: err.detail });
      case '23514': // check_violation — uključuje naše triggerske iznimke
        return res.status(422).json({ error: err.message });
      case 'P0001': // raise_exception iz trigger funkcija
        return res.status(422).json({ error: err.message });
      default:
        break;
    }
  }

  console.error(err);
  res.status(500).json({ error: 'Interna greška servera.' });
}

module.exports = errorHandler;
