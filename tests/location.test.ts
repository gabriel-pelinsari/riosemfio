import { expect, test } from "bun:test";
import worker from "../src/index";
import { fakeD1 } from "./helpers";
import { parsePhotoLocation, publicLocation } from "../src/core";

test("locations are public only for generated photos outside the test queue", async () => {
  const DB = fakeD1();
  const location = { address: "Rua do Lavradio, 123 · Centro", lat: -22.912345, lng: -43.181234 };
  const shown = { address: "Rua do Lavradio · Centro", lat: -22.912, lng: -43.181 };
  const add = (id: string, status: string, isTest: number, place: object | null) => {
    DB.raw.run(
      "INSERT INTO photos (id, r2_key, mime, created_at, ip_hash, status, is_test, location) VALUES (?, ?, 'image/jpeg', 1, 'h', ?, ?, ?)",
      [id, "o/" + id, status, isTest, place ? JSON.stringify(place) : null],
    );
  };
  add("queued", "classified", 0, location);
  add("testing", "generated", 1, location);
  add("public", "generated", 0, location);
  add("address-only", "generated", 0, { address: "Praça XV" });
  add("old", "generated", 0, null);
  const get = async (path: string) => {
    const response = await worker.fetch(new Request("https://riosemfio.com" + path), { DB } as any, {} as any);
    expect(response.status).toBe(200);
    return response.json() as Promise<{ location?: Partial<typeof location> | null; photos?: unknown[] }>;
  };

  expect((await get("/api/photo/queued")).location).toBeNull();
  expect((await get("/api/photo/testing")).location).toBeNull();
  expect((await get("/api/photo/old")).location).toBeNull();
  expect((await get("/api/photo/address-only")).location).toEqual({ address: "Praça XV" });
  expect((await get("/api/photo/public")).location).toEqual(shown);
  expect((await get("/api/map")).photos).toMatchObject([{ id: "public", location: shown }]);
});

test("location input is validated: Rio only, capped, never required", () => {
  expect(parsePhotoLocation(undefined)).toBeNull();
  expect(parsePhotoLocation("not json")).toBeNull();
  expect(parsePhotoLocation(JSON.stringify({ lat: 48.85, lng: 2.35 }))).toBeNull();
  expect(parsePhotoLocation(JSON.stringify({ lat: "-22.9", lng: -43.2 }))).toBeNull();
  expect(parsePhotoLocation(JSON.stringify({ address: "x".repeat(500) }))?.address).toHaveLength(180);
  expect(parsePhotoLocation("x".repeat(2000))).toBeNull();
  expect(publicLocation(JSON.stringify({ address: "<b>Rua A</b> 45B" }))).toEqual({ address: "<b>Rua A</b>" });
});
