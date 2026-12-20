package in.blanketrun.app;

/** Platform-independent rules shared by the service and its host-side tests. */
final class RunPolicy {
    private RunPolicy() {}

    static boolean trustedEndpoint(String base, String api) {
        return api.startsWith(base) && api.substring(base.length()).matches("/g/[0-9a-f]{32}");
    }

    static boolean fresh(long ageNs) {
        return ageNs >= 0 && ageNs <= 15000000000L;
    }

    static boolean accepts(double lat, double lng, double accuracy, long ageNs) {
        return fresh(ageNs) && accuracy >= 0 && accuracy <= 75
            && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    }

    static boolean plausible(double distanceMetres, double seconds) {
        return seconds > 0 && distanceMetres <= seconds * (120 / 3.6);
    }

    static boolean permanent(int status) {
        return status == 401 || status == 403 || status == 404 || status == 409;
    }

    static long retryDelay(int failures) {
        return 2000L << Math.min(4, Math.max(0, failures));
    }
}
