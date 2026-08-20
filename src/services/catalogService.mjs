import fs from 'node:fs/promises';

export async function seedCatalog(pool, pilotPath, geocodePath) {
  const pilot = JSON.parse(await fs.readFile(pilotPath, 'utf8'));
  const geocodes = JSON.parse(await fs.readFile(geocodePath, 'utf8'));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    for (const op of pilot.operators) {
      await client.query(
        `INSERT INTO operators(operator_id, name, country)
         VALUES($1,$2,$3)
         ON CONFLICT (operator_id) DO UPDATE SET name=EXCLUDED.name, country=EXCLUDED.country`,
        [op.operator_id, op.name, op.country]
      );
    }

    for (const site of pilot.sites) {
      await client.query(
        `INSERT INTO sites(site_id, operator_id, name, address, country)
         VALUES($1,$2,$3,$4,$5)
         ON CONFLICT (site_id) DO UPDATE SET
           operator_id=EXCLUDED.operator_id, name=EXCLUDED.name, address=EXCLUDED.address, country=EXCLUDED.country`,
        [site.site_id, site.operator_id, site.name, site.address, site.country]
      );
    }

    for (const charger of pilot.chargers) {
      await client.query(
        `INSERT INTO chargers(charger_id, site_id, model, max_kw)
         VALUES($1,$2,$3,$4)
         ON CONFLICT (charger_id) DO UPDATE SET site_id=EXCLUDED.site_id, model=EXCLUDED.model, max_kw=EXCLUDED.max_kw`,
        [charger.charger_id, charger.site_id, charger.model, charger.max_kw]
      );
      for (const connectorId of charger.connectors) {
        await client.query(
          `INSERT INTO connectors(charger_id, connector_id)
           VALUES($1,$2)
           ON CONFLICT (charger_id, connector_id) DO NOTHING`,
          [charger.charger_id, connectorId]
        );
      }
    }

    for (const geo of geocodes.geocodes) {
      await client.query(
        `INSERT INTO site_geocodes(site_id, provider, confidence, geom)
         VALUES($1,$2,$3, ST_SetSRID(ST_MakePoint($4,$5),4326))
         ON CONFLICT(site_id) DO UPDATE SET
           provider=EXCLUDED.provider,
           confidence=EXCLUDED.confidence,
           geom=EXCLUDED.geom,
           geocoded_at=now()`,
        [geo.site_id, geo.provider, geo.confidence, geo.lon, geo.lat]
      );
    }

    await client.query('COMMIT');
    return {
      operators: pilot.operators.length,
      sites: pilot.sites.length,
      chargers: pilot.chargers.length,
      geocodes: geocodes.geocodes.length
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
