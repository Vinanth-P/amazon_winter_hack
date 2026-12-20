package in.blanketrun.app;

/** Deterministic host-side tests. No Android emulator or live route service required. */
public final class RunNavigationTest {
    static void check(boolean value, String name) {
        if (!value) throw new AssertionError(name);
    }

    public static void main(String[] args) {
        String base = "https://example.invalid", group = "/g/0123456789abcdef0123456789abcdef";
        check(RunPolicy.trustedEndpoint(base, base + group), "group endpoint");
        for (String bad : new String[]{base, base + ".other.org" + group,
                base + "@other.org" + group, base + group + "/a", base + group + "?a=1"})
            check(!RunPolicy.trustedEndpoint(base, bad), "untrusted endpoint");
        check(RunPolicy.accepts(22.3072, 73.1812, 75, 15000000000L), "fresh fix at limits");
        check(!RunPolicy.accepts(22, 73, 76, 0), "weak GPS");
        check(!RunPolicy.accepts(22, 73, -1, 0), "negative accuracy");
        check(!RunPolicy.accepts(22, Double.NaN, 9, 0), "invalid longitude");
        check(!RunPolicy.accepts(22, 73, 9, 15000000001L), "stale GPS");
        check(!RunPolicy.accepts(22, 73, 9, -1), "future GPS");
        check(!RunPolicy.plausible(0, 0), "replayed fix");
        check(!RunPolicy.plausible(101, 3), "impossible jump");
        check(RunPolicy.plausible(100, 3), "maximum speed");
        for (int code : new int[]{401, 403, 404, 409})
            check(RunPolicy.permanent(code), "terminate on authorization or run end");
        for (int code : new int[]{200, 429, 500, 503})
            check(!RunPolicy.permanent(code), "temporary failure");
        check(RunPolicy.retryDelay(1) == 4000 && RunPolicy.retryDelay(12) == 32000, "bounded retry");
        System.out.println("PASS endpoint, GPS quality, age, speed, stop and retry policy");

        RunNavigation route = new RunNavigation(
            new double[]{22, 22.003, 22.003, 22.003}, new double[]{73, 73, 73, 73.003},
            10, new int[]{-1, 1, 3}, new String[]{"skip", "Turn right", "Destination ahead"}, false);
        check(route.update(22, 73) == null && route.eta == 10, "no distant prompt");
        check(route.update(22.002, 73).equals("In 110 metres, Turn right"), "approach");
        check(route.update(22.0021, 73) == null, "deduplicate approach");
        check(route.update(22.0028, 73).equals("In 20 metres, Turn right"), "near turn");
        check(route.fraction > 0.47 && route.fraction < 0.5 && route.eta == 6, "route ETA");
        check(route.update(22.005, 73.002).startsWith("Off route") && !route.onRoute, "off route");
        check(route.update(22.005, 73.0021) == null, "no off-route spam");
        check(route.update(22.003, 73.003).equals("Now, Destination ahead"), "arrival");
        check(route.onRoute && route.remaining < 0.01 && route.eta == 0, "route completion");
        RunNavigation hindi = new RunNavigation(new double[]{22, 22.001}, new double[]{73, 73},
            1, new int[]{1}, new String[]{"बाएँ मुड़ें"}, true);
        check(hindi.update(22, 73).equals("110 मीटर बाद, बाएँ मुड़ें"), "Hindi guidance");
        System.out.println("PASS route projection, turn timing, ETA, Hindi and off-route suppression");
    }
}
