const path = require("path");

// Dossier des photos envoyees. En production, UPLOADS_DIR doit pointer hors du dossier de
// l'application : l'hebergeur le remplace a chaque deploiement et les photos seraient perdues.
const UPLOADS_DIR = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : path.join(__dirname, "../../uploads");

module.exports = { UPLOADS_DIR };
