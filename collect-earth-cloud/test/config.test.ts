import { describe, expect, it } from 'vitest';
import { loadConfig, OSM_TILES, SATELLITE_TILES } from '../src/config.js';

describe('MIGRATION_DATABASE_URL', () => {
  it('is the owner connection for the migrations, unset when blank', () => {
    const env = { STORE_BACKEND: 'postgres', DATABASE_URL: 'postgres://ce_app:a@/db' };
    expect(loadConfig({ ...env, MIGRATION_DATABASE_URL: ' postgres://ce:b@/db ' }).migrationDatabaseUrl).toBe('postgres://ce:b@/db');
    expect(loadConfig({ ...env, MIGRATION_DATABASE_URL: ' ' }).migrationDatabaseUrl).toBeUndefined();
    expect(loadConfig(env).migrationDatabaseUrl).toBeUndefined();
  });
});

describe('MAP_SATELLITE_URL and the satellite pictures of the analysis map', () => {
  it("uses Esri's World Imagery when unset, another source when set, and none when off", () => {
    expect(loadConfig({}).mapSatellite).toEqual(SATELLITE_TILES);
    expect(SATELLITE_TILES.url).toBe('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}');
    expect(
      loadConfig({ MAP_SATELLITE_URL: 'https://sat.example.org/{z}/{x}/{y}.jpg', MAP_SATELLITE_ATTRIBUTION: '© Example', MAP_SATELLITE_MAX_ZOOM: '16' }).mapSatellite,
    ).toEqual({ url: 'https://sat.example.org/{z}/{x}/{y}.jpg', attribution: '© Example', attributionUrl: null, maxZoom: 16 });
    expect(loadConfig({ MAP_SATELLITE_URL: ' Off ' }).mapSatellite).toBeNull();
    expect(loadConfig({ MAP_SATELLITE_URL: 'none' }).mapSatellite).toBeNull();
    // the street map is not touched by it
    expect(loadConfig({ MAP_SATELLITE_URL: 'off' }).mapTiles).toEqual(OSM_TILES);
  });

  it('refuses a source without its attribution, a bad URL, and settings that go with nothing', () => {
    expect(() => loadConfig({ MAP_SATELLITE_URL: 'https://sat.example.org/{z}/{x}/{y}.jpg' })).toThrow(/MAP_SATELLITE_ATTRIBUTION/);
    expect(() => loadConfig({ MAP_SATELLITE_URL: 'https://sat.example.org/{z}.jpg', MAP_SATELLITE_ATTRIBUTION: 'A' })).toThrow(/MAP_SATELLITE_URL/);
    expect(() => loadConfig({ MAP_SATELLITE_ATTRIBUTION: 'A' })).toThrow(/MAP_SATELLITE_URL/);
    expect(() => loadConfig({ MAP_SATELLITE_URL: 'off', MAP_SATELLITE_ATTRIBUTION: 'A' })).toThrow(/MAP_SATELLITE_ATTRIBUTION/);
  });
});

describe('MAP_TILE_URL and the map tiles', () => {
  it('uses OpenStreetMap when unset', () => {
    expect(loadConfig({}).mapTiles).toEqual(OSM_TILES);
    expect(OSM_TILES).toEqual({
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '© OpenStreetMap contributors',
      attributionUrl: 'https://www.openstreetmap.org/copyright',
      maxZoom: 19,
    });
  });

  it('takes another tile source with its attribution', () => {
    expect(
      loadConfig({
        MAP_TILE_URL: ' https://tiles.example.org/{z}/{x}/{y}.png?key=abc ',
        MAP_TILE_ATTRIBUTION: '© Example, © OpenStreetMap contributors',
        MAP_TILE_ATTRIBUTION_URL: 'https://example.org/attribution',
        MAP_TILE_MAX_ZOOM: '18',
      }).mapTiles,
    ).toEqual({
      url: 'https://tiles.example.org/{z}/{x}/{y}.png?key=abc',
      attribution: '© Example, © OpenStreetMap contributors',
      attributionUrl: 'https://example.org/attribution',
      maxZoom: 18,
    });
    // http only for a tile server on this machine.
    expect(loadConfig({ MAP_TILE_URL: 'http://localhost:8081/{z}/{x}/{y}.png', MAP_TILE_ATTRIBUTION: 'Mine' }).mapTiles).toMatchObject({ attributionUrl: null, maxZoom: 19 });
  });

  it('refuses a tile URL without {z}, {x}, {y}, not https, without an attribution, or a bad zoom', () => {
    const attribution = { MAP_TILE_ATTRIBUTION: 'A' };
    expect(() => loadConfig({ MAP_TILE_URL: 'https://t.example.org/{z}/{x}.png', ...attribution })).toThrow(/MAP_TILE_URL/);
    expect(() => loadConfig({ MAP_TILE_URL: 'http://t.example.org/{z}/{x}/{y}.png', ...attribution })).toThrow(/MAP_TILE_URL/);
    expect(() => loadConfig({ MAP_TILE_URL: 'javascript:alert(1)//{z}/{x}/{y}', ...attribution })).toThrow(/MAP_TILE_URL/);
    expect(() => loadConfig({ MAP_TILE_URL: 'https://t.example.org/{z}/{x}/{y}.png' })).toThrow(/MAP_TILE_ATTRIBUTION/);
    expect(() => loadConfig({ MAP_TILE_URL: 'https://t.example.org/{z}/{x}/{y}.png', ...attribution, MAP_TILE_ATTRIBUTION_URL: 'ftp://x' })).toThrow(/MAP_TILE_ATTRIBUTION_URL/);
    expect(() => loadConfig({ MAP_TILE_URL: 'https://t.example.org/{z}/{x}/{y}.png', ...attribution, MAP_TILE_MAX_ZOOM: '30' })).toThrow(/MAP_TILE_MAX_ZOOM/);
    // Only Leaflet's placeholders: {z}, {x}, {y}, {-y}, {s}, {r}.
    expect(() => loadConfig({ MAP_TILE_URL: 'https://t.example.org/{z}/{x}/{y}.png?key={apikey}', ...attribution })).toThrow(/MAP_TILE_URL/);
    expect(loadConfig({ MAP_TILE_URL: 'https://{s}.t.example.org/{z}/{x}/{-y}{r}.png?y={y}', ...attribution }).mapTiles?.url).toBe('https://{s}.t.example.org/{z}/{x}/{-y}{r}.png?y={y}');
    // An attribution alone changes nothing that is not set.
    expect(() => loadConfig({ MAP_TILE_ATTRIBUTION: 'A' })).toThrow(/MAP_TILE_URL/);
  });
});

describe('the memory caches (B6)', () => {
  it('are unset (the defaults for 512 MiB) unless given; whole numbers at least 8 MB or 1 kept', () => {
    const c = loadConfig({});
    expect([c.parsedCacheMb, c.servedCacheMb, c.mapBuildsKept, c.projectStatesKept]).toEqual([undefined, undefined, undefined, undefined]);
    const big = loadConfig({ PARSED_FILES_CACHE_MB: '384', SERVED_FILES_CACHE_MB: '128', MAP_BUILDS_KEPT: '8', PROJECT_STATES_KEPT: '6' });
    expect([big.parsedCacheMb, big.servedCacheMb, big.mapBuildsKept, big.projectStatesKept]).toEqual([384, 128, 8, 6]);
    for (const [name, value] of [['PARSED_FILES_CACHE_MB', '4'], ['SERVED_FILES_CACHE_MB', 'x'], ['MAP_BUILDS_KEPT', '0'], ['PROJECT_STATES_KEPT', '1.5']]) {
      expect(() => loadConfig({ [name]: value }), name).toThrow(new RegExp(name));
    }
  });
});

describe('the PostgreSQL connections (PG_POOL_MAX)', () => {
  it("is unset (the driver's 10) unless given; a whole number of at least 1", () => {
    expect(loadConfig({}).dbPoolMax).toBeUndefined();
    expect(loadConfig({ PG_POOL_MAX: '25' }).dbPoolMax).toBe(25);
    for (const value of ['0', 'x', '2.5']) expect(() => loadConfig({ PG_POOL_MAX: value }), value).toThrow(/PG_POOL_MAX/);
  });
});

describe("the Explorer's server for the grid (EXPLORER_API_URL, EXPLORER_GRID_KEY)", () => {
  it('reads the address without its trailing / and the key, both unset when blank', () => {
    expect(loadConfig({ EXPLORER_API_URL: ' https://explorer.example.org/ ', EXPLORER_GRID_KEY: ' k3y ' })).toMatchObject({ explorerApiUrl: 'https://explorer.example.org', explorerGridKey: 'k3y' });
    expect(loadConfig({ EXPLORER_API_URL: 'http://127.0.0.1:5001/x' }).explorerApiUrl).toBe('http://127.0.0.1:5001/x');
    expect(loadConfig({ EXPLORER_API_URL: 'http://localhost:5001' }).explorerApiUrl).toBe('http://localhost:5001');
    const none = loadConfig({ EXPLORER_API_URL: ' ', EXPLORER_GRID_KEY: '' });
    expect([none.explorerApiUrl, none.explorerGridKey]).toEqual([undefined, undefined]);
  });

  it('refuses an address that is not https (http only on this machine)', () => {
    for (const value of ['http://explorer.example.org', 'explorer.example.org', 'ftp://x']) expect(() => loadConfig({ EXPLORER_API_URL: value }), value).toThrow(/EXPLORER_API_URL/);
  });

  it('are not read in the local mode', () => {
    const local = loadConfig({ LOCAL_MODE: '1', EXPLORER_API_URL: 'https://explorer.example.org', EXPLORER_GRID_KEY: 'k3y' });
    expect([local.explorerApiUrl, local.explorerGridKey]).toEqual([undefined, undefined]);
  });
});
