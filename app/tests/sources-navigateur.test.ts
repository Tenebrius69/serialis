// Tests sans réseau sur des réponses figées. Lancement : npx tsx --test tests/sources-navigateur.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { episodesAudit, resolveShow } from "../core/sources/tvmaze";
import { fetchAnilistEpisodes, donneesGql } from "../core/sources/anilist";
import { FileRequetes } from "../src/autonome/file-requetes";

test("TVMaze : réponse figée analysée (épisodes, résolution par TVDB)", async () => {
  const brut = [
    { id: 11, name: "Pilote", season: 1, number: 1, airdate: "2020-01-02", airstamp: "2020-01-02T20:00:00+00:00", type: "regular", runtime: 45, summary: "<p>x</p>" },
    { id: 12, name: "Fin", season: 1, number: 2, airdate: "2020-01-09", airstamp: null, type: "season_finale" },
  ];
  const eps = episodesAudit(brut);
  assert.equal(eps.length, 2);
  assert.deepEqual([eps[0].season, eps[0].number, eps[0].title, eps[0].trackerId], [1, 1, "Pilote", 11]);
  assert.equal(eps[1].type, "season_finale");
  const appels: string[] = [];
  const r = await resolveShow({ title: "X", tvdb_id: 5 }, async (c) => { appels.push(c); return c.includes("thetvdb=5") ? { id: 77, name: "X" } : null; });
  assert.deepEqual([r?.id, r?.via, appels], [77, "tvdb", ["/lookup/shows?thetvdb=5"]]);
});

test("AniList : réponse figée (calendrier + estimation) et erreur GraphQL", async () => {
  const media = { id: 9, title: { romaji: "Ani", english: null }, format: "TV", episodes: 3, status: "RELEASING", seasonYear: 2024,
    startDate: { year: 2024, month: 1, day: 5 }, endDate: null, coverImage: { medium: "http://i" },
    airingSchedule: { pageInfo: { hasNextPage: false }, nodes: [{ episode: 1, airingAt: 1704484800 }] } };
  const gql: any = async () => ({ Page: { media: [media] } });
  const r = await fetchAnilistEpisodes(gql, [{ id: 9, type: "TV", season: 1, offset: null }]);
  assert.equal(r.episodes.length, 3);
  assert.equal(r.episodes[0].airstamp, "2024-01-05T20:00:00.000Z");
  assert.equal(r.episodes[1].airdate, "2024-01-12");
  assert.deepEqual([r.status, r.name, r.year], ["Continuing", "Ani", 2024]);
  assert.throws(() => donneesGql({ errors: [{}] }), /AniList/);
});

test("File : reprise après 429 avec Retry-After, sans attente réelle", async () => {
  const attentes: number[] = [];
  let n = 0;
  const f: any = async () => (++n === 1 ? new Response("", { status: 429, headers: { "Retry-After": "2" } }) : new Response("{}", { status: 200 }));
  const file = new FileRequetes({ ecartMs: 0, fetch: f, dormir: async (ms) => { attentes.push(ms); } });
  const res = await file.requete("https://api.tvmaze.com/x");
  assert.deepEqual([res.status, n, attentes.includes(2000)], [200, 2, true]);
});
