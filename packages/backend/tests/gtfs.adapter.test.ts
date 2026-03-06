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
    assert.equal(snapshot.lines[0]?.name, "Metro 1");
    assert.equal(snapshot.lines[0]?.color, "#FEC601");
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

test("loadGtfsStatic respects an explicit missing GTFS_DIR with a clear error", async () => {
  const missingBase = await fs.mkdtemp(path.join(os.tmpdir(), "metroempty-"));
  const originalCwd = process.cwd();
  const originalGtfsDir = process.env.GTFS_DIR;

  try {
    process.chdir(missingBase);
    process.env.GTFS_DIR = path.join(missingBase, "does-not-exist");

    await assert.rejects(() => loadGtfsStatic(), {
      message: /ENOENT|no such file or directory|cannot find/i,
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

test("loadGtfsStatic preserves branched variants for the same canonical line", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "metrogtfs-branch-"));
  const gtfsDir = path.join(rootDir, "data", "gtfs");

  await fs.mkdir(gtfsDir, { recursive: true });

  await Promise.all([
    fs.writeFile(
      path.join(gtfsDir, "stops.txt"),
      [
        "stop_id,stop_name,stop_lat,stop_lon",
        "1,Empalme,39.5,-0.4",
        "2,Branch A,39.51,-0.41",
        "3,Branch B,39.49,-0.39",
        "4,Dr. Lluch,39.47,-0.35",
      ].join("\n"),
      "utf8",
    ),
    fs.writeFile(
      path.join(gtfsDir, "routes.txt"),
      [
        "route_id,route_long_name,route_short_name,route_type,route_color",
        "tram4,,4,0,00AEEF",
      ].join("\n"),
      "utf8",
    ),
    fs.writeFile(
      path.join(gtfsDir, "trips.txt"),
      [
        "route_id,service_id,trip_id,trip_headsign,direction_id,shape_id",
        "tram4,1,t1,Branch A,0,s1",
        "tram4,1,t2,Branch B,1,s2",
      ].join("\n"),
      "utf8",
    ),
    fs.writeFile(
      path.join(gtfsDir, "stop_times.txt"),
      [
        "trip_id,stop_sequence,stop_id",
        "t1,1,1",
        "t1,2,2",
        "t1,3,4",
        "t2,1,1",
        "t2,2,3",
        "t2,3,4",
      ].join("\n"),
      "utf8",
    ),
    fs.writeFile(
      path.join(gtfsDir, "shapes.txt"),
      [
        "shape_id,shape_pt_sequence,shape_pt_lat,shape_pt_lon",
        "s1,1,39.5,-0.4",
        "s1,2,39.51,-0.41",
        "s1,3,39.47,-0.35",
        "s2,1,39.5,-0.4",
        "s2,2,39.49,-0.39",
        "s2,3,39.47,-0.35",
      ].join("\n"),
      "utf8",
    ),
  ]);

  try {
    const snapshot = await loadGtfsStatic(gtfsDir);
    const t4 = snapshot.lines.find((line) => line.id === "T4");

    assert.ok(t4);
    assert.deepEqual(t4.stations, ["1", "2", "4", "3"]);
    assert.equal(t4.variants?.length, 2);
    assert.deepEqual(
      t4.variants?.map((variant) => variant.stations),
      [
        ["1", "2", "4"],
        ["1", "3", "4"],
      ],
    );
  } finally {
    await fs.rm(rootDir, { recursive: true, force: true });
  }
});

test("loadGtfsStatic filters low-frequency short-turn variants from canonical line geometry", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "metrogtfs-shortturn-"));
  const gtfsDir = path.join(rootDir, "data", "gtfs");

  await fs.mkdir(gtfsDir, { recursive: true });

  const mainTrips = Array.from({ length: 12 }, (_, index) => `main${index + 1}`);
  const shortTrips = ["short1"];
  const tripRows = [
    "route_id,service_id,trip_id,trip_headsign,direction_id,shape_id",
    ...mainTrips.map((tripId) => `line5-main,1,${tripId},Airport,0,s-main`),
    ...shortTrips.map((tripId) => `line5-short,1,${tripId},Machado,0,s-short`),
  ];
  const stopTimeRows = [
    "trip_id,stop_sequence,stop_id",
    ...mainTrips.flatMap((tripId) => [
      `${tripId},1,1`,
      `${tripId},2,2`,
      `${tripId},3,3`,
      `${tripId},4,4`,
    ]),
    ...shortTrips.flatMap((tripId) => [
      `${tripId},1,1`,
      `${tripId},2,2`,
      `${tripId},3,5`,
    ]),
  ];

  await Promise.all([
    fs.writeFile(
      path.join(gtfsDir, "stops.txt"),
      [
        "stop_id,stop_name,stop_lat,stop_lon",
        "1,Maritim,39.45,-0.33",
        "2,Alameda,39.46,-0.34",
        "3,Aragon,39.47,-0.35",
        "4,Aeroport,39.48,-0.36",
        "5,Machado Depot Access,39.49,-0.37",
      ].join("\n"),
      "utf8",
    ),
    fs.writeFile(
      path.join(gtfsDir, "routes.txt"),
      [
        "route_id,route_long_name,route_short_name,route_type,route_color",
        "line5-main,,5,1,8884BF",
        "line5-short,,5,1,8884BF",
      ].join("\n"),
      "utf8",
    ),
    fs.writeFile(path.join(gtfsDir, "trips.txt"), tripRows.join("\n"), "utf8"),
    fs.writeFile(path.join(gtfsDir, "stop_times.txt"), stopTimeRows.join("\n"), "utf8"),
    fs.writeFile(
      path.join(gtfsDir, "shapes.txt"),
      [
        "shape_id,shape_pt_sequence,shape_pt_lat,shape_pt_lon",
        "s-main,1,39.45,-0.33",
        "s-main,2,39.46,-0.34",
        "s-main,3,39.47,-0.35",
        "s-main,4,39.48,-0.36",
        "s-short,1,39.45,-0.33",
        "s-short,2,39.46,-0.34",
        "s-short,3,39.49,-0.37",
      ].join("\n"),
      "utf8",
    ),
  ]);

  try {
    const snapshot = await loadGtfsStatic(gtfsDir);
    const l5 = snapshot.lines.find((line) => line.id === "L5");

    assert.ok(l5);
    assert.equal(l5.variants?.length, 1);
    assert.deepEqual(l5.variants?.[0]?.stations, ["1", "2", "3", "4"]);
    assert.deepEqual(l5.stations, ["1", "2", "3", "4"]);
    assert.equal(l5.stations.includes("5"), false);
  } finally {
    await fs.rm(rootDir, { recursive: true, force: true });
  }
});
