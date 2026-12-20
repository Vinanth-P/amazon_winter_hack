import { useState } from "react";
import { LocateFixed, MapPin } from "lucide-react";
import type { Spot } from "./location";
import type { ServiceArea } from "./model";
import { Address } from "./places";
import { baseApi } from "./scope";

type Center = { placeId: string } | { lat: number; lng: number };

export function readArea(data: FormData) {
  if (data.has("findingArea")) throw Error("Wait for your location before continuing.");
  if (!data.has("radiusKm")) return;
  const radiusKm = Number(data.get("radiusKm"));
  const placeId = data.get("areaPlaceId");
  if (placeId) return { radiusKm, placeId: String(placeId) };
  if (data.has("areaLat"))
    return { radiusKm, lat: Number(data.get("areaLat")), lng: Number(data.get("areaLng")) };
  return { radiusKm };
}

export function AreaPicker({ current }: { current?: ServiceArea }) {
  const [selection, select] = useState<{ label: string; center?: Center } | undefined>(
    current && { label: current.name },
  );
  const [locating, setLocating] = useState(false);
  const [error, fail] = useState("");
  const center = selection?.center;

  function locate() {
    if (!navigator.geolocation) return fail("Location unavailable. Search for a city instead.");
    setLocating(true);
    fail("");
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      // Only send the approximate center to the lookup service.
      const lat = Number(coords.latitude.toFixed(2));
      const lng = Number(coords.longitude.toFixed(2));
      try {
        const response = await fetch(baseApi + "/places/reverse?at=" + lat + "," + lng, {
          signal: AbortSignal.timeout(12000),
        });
        const spot: Spot | null = response.ok ? await response.json() : null;
        const label = spot?.address || spot?.title;
        if (!label) fail("We couldn’t identify this area. Search for your city in India.");
        else select({ label, center: { lat, lng } });
      } catch {
        fail("Location lookup failed. Try again or search by city.");
      } finally {
        setLocating(false);
      }
    }, (err) => {
      setLocating(false);
      fail(err.code === 1 ? "Location permission denied. Search by city instead." :
        "We couldn’t get a GPS fix. Search by city or try again outdoors.");
    }, { timeout: 10000, enableHighAccuracy: true });
  }

  return <div className="areaPicker">
    {selection ? <>
      <div className="areaLocation">
        <MapPin aria-hidden />
        <strong>{selection.label}</strong>
        <button type="button" onClick={() => select(undefined)}>Change</button>
      </div>
      {center && ("placeId" in center ?
        <input type="hidden" name="areaPlaceId" value={center.placeId} /> :
        <>
          <input type="hidden" name="areaLat" value={center.lat} />
          <input type="hidden" name="areaLng" value={center.lng} />
        </>)}
      <label>
        Radius (km)
        <input type="number" required name="radiusKm" min={1} max={500} defaultValue={current?.radiusKm ?? 30} />
      </label>
      <small>Choose 1–500 km around this point for your group’s places and street reports.</small>
    </> : <>
      <small>Choose a public landmark or city in India. GPS rounds your location to about 1 km before lookup.</small>
      {locating && <input type="hidden" name="findingArea" value="1" />}
      <button type="button" className="secondary" onClick={locate} disabled={locating}>
        <LocateFixed aria-hidden /> {locating ? "Finding your area…" : "Use my location"}
      </button>
      {error && <small role="alert" className="error">{error}</small>}
      <fieldset disabled={locating}>
        <Address prefix="area" choose={p => {
          fail("");
          select({ label: p.address || p.title, center: { placeId: p.placeId } });
        }} />
      </fieldset>
    </>}
  </div>;
}
