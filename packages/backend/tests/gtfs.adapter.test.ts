import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

import { loadGtfsStatic } from "../src/adapters/gtfs.adapter";
import { knownFgvLineColor } from "../src/adapters/fgv.adapter";
import { fgvLineColors, stationIdNameMap } from "@metrovlc/shared";

const createFixture = async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "metrogtfs-"));
  const gtfsDir = path.join(rootDir, "data", "gtfs");

  await fs.mkdir(gtfsDir, { recursive: true });

  await Promise.all([
    fs.writeFile(
      path.join(gtfsDir, "stops.txt"),
      [
        "stop_id,stop_name,stop_lat,stop_lon",
        "10,Colón,39.4689,-0.3774",
        "11,Xàtiva,39.4750,-0.3766",
      ].join("\n"),
      "utf8",
    ),
    fs.writeFile(
      path.join(gtfsDir, "routes.txt"),
      [
        "route_id,route_long_name,route_short_name,route_type,route_color",
        "1,,1,3,123456",
      ].join("\n"),
      "utf8",
    ),
    fs.writeFile(
      path.join(gtfsDir, "trips.txt"),
      [
        "route_id,service_id,trip_id,trip_headsign,direction_id,shape_id",
        "1,1,t1,Center,0,s1",
      ].join("\n"),
      "utf8",
    ),
    fs.writeFile(
      path.join(gtfsDir, "stop_times.txt"),
      [
        "trip_id,stop_sequence,stop_id",
        "t1,1,10",
        "t1,2,11",
      ].join("\n"),
      "utf8",
    ),
    fs.writeFile(
      path.join(gtfsDir, "shapes.txt"),
      [
        "shape_id,shape_pt_sequence,shape_pt_lat,shape_pt_lon",
        "s1,1,39.4689,-0.3774",
        "s1,2,39.4750,-0.3766",
      ].join("\n"),
      "utf8",
    ),
  ]);

  return { rootDir, gtfsDir };
};

test("loadGtfsStatic loads GTFS data from explicit path", async () => {
  const { rootDir, gtfsDir } = await createFixture();

  try {
    const snapshot = await loadGtfsStatic(gtfsDir);

    assert.equal(snapshot.stations.length, 2);
    assert.equal(snapshot.lines.length, 1);
    assert.equal(snapshot.lines[0]?.id, "L1");
    assert.equal(snapshot.lines[0]?.name, "1");
    assert.equal(snapshot.lines[0]?.color, "#123456");
    assert.equal(snapshot.stations[0]?.lines[0], "L1");
    assert.equal(snapshot.lines[0]?.shape.length, 2);
  } finally {
    await fs.rm(rootDir, { recursive: true, force: true });
  }
});

test("loadGtfsStatic resolves GTFS_DIR env var", async () => {
  const { rootDir, gtfsDir } = await createFixture();
  const originalCwd = process.cwd();
  const originalGtfsDir = process.env.GTFS_DIR;
  const tempCwd = await fs.mkdtemp(path.join(os.tmpdir(), "metrocwd-"));

  try {
    process.chdir(tempCwd);
    process.env.GTFS_DIR = gtfsDir;

    const snapshot = await loadGtfsStatic();

    assert.equal(snapshot.stations.length, 2);
  } finally {
    process.chdir(originalCwd);
    if (originalGtfsDir === undefined) {
      delete process.env.GTFS_DIR;
    } else {
      process.env.GTFS_DIR = originalGtfsDir;
    }

    await fs.rm(rootDir, { recursive: true, force: true });
    await fs.rm(tempCwd, { recursive: true, force: true });
  }
});

test("loadGtfsStatic resolves from process cwd when data/gtfs exists", async () => {
  const { rootDir } = await createFixture();
  const originalCwd = process.cwd();
  const originalGtfsDir = process.env.GTFS_DIR;

  try {
    process.chdir(rootDir);
    delete process.env.GTFS_DIR;

    const snapshot = await loadGtfsStatic();

    assert.equal(snapshot.lines[0]?.id, "L1");
  } finally {
    process.chdir(originalCwd);
    if (originalGtfsDir === undefined) {
      delete process.env.GTFS_DIR;
    } else {
      process.env.GTFS_DIR = originalGtfsDir;
    }

    await fs.rm(rootDir, { recursive: true, force: true });
  }
});

test("loadGtfsStatic fails with clear message when directory is missing", async () => {
  const missingBase = await fs.mkdtemp(path.join(os.tmpdir(), "metroempty-"));
  const originalCwd = process.cwd();
  const originalGtfsDir = process.env.GTFS_DIR;

  try {
    process.chdir(missingBase);
    delete process.env.GTFS_DIR;

    await assert.rejects(() => loadGtfsStatic(), {
      message: /GTFS data directory not found\./,
    });
  } finally {
    process.chdir(originalCwd);
    if (originalGtfsDir === undefined) {
      delete process.env.GTFS_DIR;
    } else {
      process.env.GTFS_DIR = originalGtfsDir;
    }

    await fs.rm(missingBase, { recursive: true, force: true });
  }
});

test("backend expects shared line color contract", () => {
  assert.equal(fgvLineColors["1"], "#FEC601");
  assert.equal(knownFgvLineColor("L1"), fgvLineColors["1"]);
  assert.equal(stationIdNameMap["70"], "Colón");
});
