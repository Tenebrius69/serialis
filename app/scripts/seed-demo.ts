// Remplit une base de DÉMO (séries fictives, aucun jeton, aucun serveur réel) dans le catalogue actuel. Usage :
//   PLEX_PLANNER_DB_PATH=data/demo.db npx tsx scripts/seed-demo.ts
import { db } from "../server/data/db";

const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const utc = (n: number) => `${day(n)}T20:00:00.000Z`;

const MOTS_A = ["Les Veilleurs", "Atelier", "Station", "Le Jardin", "Cartographes", "Maison", "Horizon", "Archives", "Le Phare", "Quartier", "Les Marées", "Signal"];
const MOTS_B = ["de Minuit", "Cobalt", "Zéphyr", "des Ombres", "d'Argile", "Lointaine", "Perdu", "Oubliées", "du Nord", "Neuf", "d'Hiver", "Fantôme"];
const STATUTS = ["continuing", "ended", "upcoming", "continuing"] as const;
const LANGUES: Array<[string, string]> = [["fra", "AAC"], ["eng", "AAC"], ["jpn", "AAC"], ["", "AC3"]];

const run = db.transaction(() => {
  db.prepare("DELETE FROM series").run();
  db.prepare("DELETE FROM sections").run();
  db.prepare("DELETE FROM sources WHERE name = 'Serveur démo'").run();
  const src = Number(db.prepare("INSERT INTO sources (name, kind, machine_id) VALUES ('Serveur démo', 'plex', 'demo')").run().lastInsertRowid);
  const sec = (title: string, key: string) => Number(db.prepare("INSERT INTO sections (source_id, plex_key, title) VALUES (?, ?, ?)").run(src, key, title).lastInsertRowid);
  const sections = [sec("Séries TV", "1"), sec("Séries Anime", "2")];

  const insSerie = db.prepare(`INSERT INTO series (section_id, rating_key, title, year, summary, status, audited_at, plex_added_at, plex_updated_at)
    VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?)`);
  const insExt = db.prepare("INSERT INTO external_ids (series_id, service, value) VALUES (?, 'tvmaze', ?)");
  const insSeason = db.prepare("INSERT INTO seasons (series_id, season_number, episode_count) VALUES (?, ?, ?)");
  const insEp = db.prepare(`INSERT INTO episodes (series_id, season_number, episode_number, title, air_date, air_at_utc, tracker, summary)
    VALUES (?, ?, ?, ?, ?, ?, 'tvmaze', ?)`);
  const insFile = db.prepare(`INSERT INTO episode_files (episode_id, resolution, container, video_codec, audio_codec, audio_channels, streams_read_at, plex_rating_key)
    VALUES (?, ?, 'mkv', ?, ?, 2, CURRENT_TIMESTAMP, ?)`);
  const insStream = db.prepare("INSERT INTO file_streams (file_id, stream_type, language_code, codec, channels, title) VALUES (?, ?, ?, ?, ?, ?)");

  let n = 0;
  for (let i = 0; i < 48; i++) {
    const title = `${MOTS_A[i % MOTS_A.length]} ${MOTS_B[(i * 5 + 3) % MOTS_B.length]}${i >= 12 ? ` ${Math.floor(i / 12) + 1}` : ""}`;
    const statut = STATUTS[i % STATUTS.length];
    const sid = Number(insSerie.run(sections[i % 2], `demo-${i}`, title, 2015 + (i % 11), `Série fictive « ${title} » pour la démonstration de Sérialis.`, statut, Date.now(), Date.now()).lastInsertRowid);
    insExt.run(sid, String(100000 + i));
    const [lang, codec] = LANGUES[i % LANGUES.length];
    for (let s = 1; s <= 2; s++) {
      insSeason.run(sid, s, 6);
      for (let e = 1; e <= 6; e++) {
        // saison 1 passée ; saison 2 : autour d'aujourd'hui pour alimenter le Planning
        const offset = s === 1 ? -200 + e * 7 + (i % 5) : -14 + e * 7 + (i % 6);
        const epId = Number(insEp.run(sid, s, e, `Épisode ${e}`, day(offset), utc(offset), `Résumé de l'épisode ${e}.`).lastInsertRowid);
        const aired = offset <= 0;
        if (aired && !(i % 7 === 0 && e === 3)) { // quelques manquants
          const f = Number(insFile.run(epId, i % 3 === 0 ? "720" : "1080", i % 5 === 0 ? "hevc" : "h264", codec, `demo-${i}-${s}-${e}`).lastInsertRowid);
          insStream.run(f, "audio", lang || null, codec.toLowerCase(), 2, lang ? null : "Piste sans langue");
          if (i % 2 === 0) insStream.run(f, "subtitle", "fra", "srt", null, null);
        }
        n++;
      }
    }
  }
  return n;
});

console.log(`Base de démo : 48 séries fictives, ${run()} épisodes.`);
