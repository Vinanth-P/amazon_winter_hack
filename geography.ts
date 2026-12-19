// Coarse coordinate envelope including Lakshadweep and the Andaman and Nicobar
// Islands. It overlaps neighbouring countries. Check the provider's country
// before persisting an address or a group centre.
export function inIndia(lat: unknown, lng: unknown): boolean {
  return typeof lat === "number" && lat >= 6 && lat <= 38 &&
    typeof lng === "number" && lng >= 68 && lng <= 98;
}
