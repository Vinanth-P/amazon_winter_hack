package in.blanketrun.app;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.location.*;
import android.media.AudioAttributes;
import android.os.*;
import android.speech.tts.TextToSpeech;
import android.util.Base64;

import org.json.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.*;

/** Started while the volunteer is on screen. No location history, token or route
 * is saved to disk or included in an Intent. The browser owns foreground fixes. */
public final class RunService extends Service implements LocationListener {
    private static final String CHANNEL = "delivery_location", STOP = "in.blanketrun.app.STOP";
    private static final int NOTICE = 806;
    private static final Handler main = new Handler(Looper.getMainLooper());
    private static volatile Session session;
    private static volatile RunService service;
    private static volatile boolean visible = true, voice;
    private static volatile String stopped = "";
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private LocationManager gps;
    private TextToSpeech speech;
    private boolean ready, watching, busy;
    private Location latest;
    private long lastCheck, lastUpload, lastSentFix, lastChat, nextAttempt;
    private int failures;
    private String status;

    private static final class Session {
        final String run, stopId, api, token;
        final long expiry;
        final boolean hi;
        final RunNavigation nav;
        Session(JSONObject x) throws JSONException {
            run = x.getString("run");
            stopId = x.getString("stopId");
            api = x.getString("api");
            token = x.getString("token");
            hi = x.optBoolean("hi");
            String base = BuildConfig.API_BASE;
            if (!RunPolicy.trustedEndpoint(base, api)
                || !run.matches("[a-zA-Z0-9_-]{1,100}") || !stopId.matches("[a-zA-Z0-9_-]{1,100}"))
                throw new IllegalArgumentException();
            String payload = token.split("\\.")[1];
            JSONObject claims = new JSONObject(new String(Base64.decode(payload, Base64.URL_SAFE), StandardCharsets.UTF_8));
            expiry = claims.getLong("exp") * 1000;
            if (expiry <= System.currentTimeMillis()) throw new IllegalArgumentException();
            nav = navigation(x.optJSONObject("plan"), hi);
        }
    }

    public static boolean start(Activity activity, String json) {
        try {
            if (!visible || activity.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                    != PackageManager.PERMISSION_GRANTED) return false;
            JSONObject x = new JSONObject(json);
            Session next = new Session(x);
            synchronized (RunService.class) {
                if (!visible) return false;
                activity.startForegroundService(new Intent(activity, RunService.class));
                session = next;
                stopped = "";
                voice = x.optBoolean("voice", voice);
            }
            return true;
        } catch (RuntimeException | JSONException invalid) {
            return false;
        }
    }

    public static synchronized void stop(Context context) {
        session = null;
        voice = false;
        context.stopService(new Intent(context, RunService.class));
    }

    public static boolean running(String run) {
        Session s = session;
        return s != null && s.run.equals(run) && s.expiry > System.currentTimeMillis();
    }

    public static String stoppedRun() { return stopped; }

    public static void foreground(boolean value) {
        visible = value;
        main.post(() -> {
            RunService current = service;
            if (current == null) return;
            if (visible && current.speech != null) current.speech.stop();
            current.watch();
        });
    }

    public static void setVoice(boolean value) {
        voice = value;
        main.post(() -> {
            RunService current = service;
            if (current != null && !voice && current.speech != null) current.speech.stop();
        });
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        service = this;
        gps = getSystemService(LocationManager.class);
        getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel(
            CHANNEL, "Delivery location", NotificationManager.IMPORTANCE_LOW));
    }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        Session s;
        synchronized (RunService.class) { s = session; }
        if (s == null) { stopSelf(); return START_NOT_STICKY; }
        if (intent != null && STOP.equals(intent.getAction())) {
            if (s.run.equals(intent.getStringExtra("run"))) end(s, true);
            return START_NOT_STICKY;
        }
        status = s.hi ? "GPS चालू है" : "Location sharing enabled";
        try {
            startForeground(NOTICE, notification(s));
        } catch (RuntimeException denied) {
            end(s, false);
            return START_NOT_STICKY;
        }
        watch();
        main.removeCallbacks(tick);
        main.post(tick);
        return START_NOT_STICKY;
    }

    private Notification notification(Session s) {
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP), flags);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, RunService.class)
            .setAction(STOP).putExtra("run", s.run), flags);
        return new Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle(s.hi ? "Blanket Run · डिलीवरी जारी" : "Blanket Run · Delivery in progress")
            .setContentText(status).setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .addAction(new Notification.Action.Builder((android.graphics.drawable.Icon)null,
                s.hi ? "GPS बंद करें" : "Stop GPS", stop).build())
            .build();
    }

    private void show(Session s, String message) {
        if (s != session || message.equals(status)) return;
        status = message;
        getSystemService(NotificationManager.class).notify(NOTICE, notification(s));
    }

    private void end(Session s, boolean clear) {
        synchronized (RunService.class) {
            if (s != session) return;
            session = null;
            stopped = s.run;
            voice = false;
        }
        if (clear) network.execute(() -> {
            try { request(s, "/positions/" + s.run, "{\"stop\":true}"); }
            catch (Exception ignored) { /* The position expires server-side if offline. */ }
        });
        MainActivity.reportStop(s.run);
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private void watch() {
        Session s = session;
        if (s == null || gps == null) return;
        if (visible) {
            if (watching) gps.removeUpdates(this);
            watching = false;
            latest = null;
            if (speech != null) speech.stop();
        } else if (!watching) {
            try {
                gps.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2500, 0, this);
                watching = true;
                lastCheck = lastUpload = lastSentFix = nextAttempt = failures = 0;
                if (voice) initSpeech();
            } catch (SecurityException | IllegalArgumentException error) {
                end(s, true);
            }
        }
    }

    @Override public void onLocationChanged(Location p) {
        Session s = session;
        if (s == null || visible || !p.hasAccuracy() || !RunPolicy.accepts(
            p.getLatitude(), p.getLongitude(), p.getAccuracy(), age(p))) return;
        if (latest != null) {
            double seconds = (p.getElapsedRealtimeNanos() - latest.getElapsedRealtimeNanos()) / 1e9;
            if (!RunPolicy.plausible(latest.distanceTo(p), seconds)) return;
        }
        latest = p;
        if (s.nav != null) {
            String cue = s.nav.update(p.getLatitude(), p.getLongitude());
            if (voice && ready && cue != null && !visible && failures == 0) {
                int language = speech.setLanguage(new Locale(s.hi ? "hi" : "en", "IN"));
                if (language >= TextToSpeech.LANG_AVAILABLE)
                    speech.speak(cue, TextToSpeech.QUEUE_FLUSH, null, "turn");
            }
        }
        if (!busy && SystemClock.elapsedRealtime() - lastUpload >= 5000) {
            main.removeCallbacks(tick);
            main.post(tick);
        }
    }

    @Override public void onProviderEnabled(String provider) {}
    @Override public void onProviderDisabled(String provider) { latest = null; }
    @Override public void onStatusChanged(String provider, int status, Bundle extras) {}

    private static long age(Location p) {
        return SystemClock.elapsedRealtimeNanos() - p.getElapsedRealtimeNanos();
    }

    private void initSpeech() {
        if (speech != null) return;
        speech = new TextToSpeech(this, result -> main.post(() -> {
            if (speech == null || result != TextToSpeech.SUCCESS) return;
            speech.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
            ready = true;
        }));
    }

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            Session s = session;
            if (service != RunService.this || s == null) return;
            if (s.expiry <= System.currentTimeMillis()) { end(s, false); return; }
            main.postDelayed(this, 2500);
            if (visible || busy) return;
            long now = SystemClock.elapsedRealtime();
            if (lastChat == 0 || now - lastChat >= 30000) {
                lastChat = now;
                MainActivity.pollChat();
            }
            if (now < nextAttempt) return;
            boolean check = lastCheck == 0 || now - lastCheck >= 30000;
            Location fix = latest != null && RunPolicy.fresh(age(latest)) ? latest : null;
            if (fix == null) show(s, s.hi ? "GPS का इंतज़ार है" : "Waiting for an accurate GPS fix");
            boolean upload = fix != null && fix.getElapsedRealtimeNanos() > lastSentFix
                && (lastUpload == 0 || now - lastUpload >= 5000);
            if (!check && !upload) return;
            String payload;
            try {
                payload = upload ? position(s, fix).toString() : null;
            } catch (JSONException invalid) { return; }
            if (upload) lastUpload = now;
            busy = true;
            network.execute(() -> {
                int result = send(s, check, payload);
                main.post(() -> {
                    busy = false;
                    if (session != s || service != RunService.this) return;
                    if (result == 204) return;
                    if (RunPolicy.permanent(result)) {
                        end(s, false);
                    } else if (result != 200) {
                        failures = Math.min(4, failures + 1);
                        nextAttempt = SystemClock.elapsedRealtime() + RunPolicy.retryDelay(failures);
                        if (speech != null) speech.stop();
                        show(s, s.hi ? "कनेक्शन की प्रतीक्षा" : "Connection interrupted · Retrying");
                    } else {
                        failures = 0;
                        if (check) lastCheck = now;
                        if (upload) lastSentFix = fix.getElapsedRealtimeNanos();
                        if (upload) show(s, s.nav != null && s.nav.onRoute
                            ? String.format(Locale.ROOT, "%.1f km · ~%d min", s.nav.remaining / 1000, s.nav.eta)
                            : s.hi ? "GPS चालू है" : "Sharing location");
                    }
                });
            });
        }
    };

    private JSONObject position(Session s, Location p) throws JSONException {
        JSONObject body = new JSONObject().put("lat", p.getLatitude()).put("lng", p.getLongitude())
            .put("accuracy", p.getAccuracy()).put("at", p.getTime()).put("stopId", s.stopId);
        if (p.hasBearing()) body.put("heading", p.getBearing());
        if (s.nav != null && s.nav.onRoute) body.put("minutes", s.nav.eta)
            .put("km", s.nav.remaining / 1000).put("pct", 100 * s.nav.fraction);
        return body;
    }

    private static int send(Session s, boolean check, String payload) {
        try {
            if (s != session || visible) return 204;
            if (check) {
                JSONObject board = request(s, "/board", null);
                // Public/revoked board views omit the approved crew roster.
                if (!board.has("crew")) return 403;
                JSONArray runs = board.getJSONArray("runs");
                boolean active = false;
                for (int i = 0; i < runs.length(); i++) {
                    JSONObject r = runs.getJSONObject(i);
                    if (s.run.equals(r.getString("id")) && r.getInt("left") > 0
                        && r.getJSONObject("alloc").optInt(s.stopId) > 0) active = true;
                }
                if (!active) return 409;
            }
            if (payload != null && s == session && !visible) request(s, "/positions/" + s.run, payload);
            return 200;
        } catch (HttpError e) { return e.code; }
        catch (IOException | JSONException e) { return 503; }
    }

    private static final class HttpError extends IOException {
        final int code;
        HttpError(int code) { this.code = code; }
    }

    private static JSONObject request(Session s, String path, String body) throws IOException, JSONException {
        HttpURLConnection connection = (HttpURLConnection) new URL(s.api + path).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(6000);
            connection.setRequestProperty("Authorization", "Bearer " + s.token);
            if (body != null) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }
            }
            int code = connection.getResponseCode();
            if (code != 200) throw new HttpError(code);
            if (body != null) return null;
            try (InputStream in = connection.getInputStream()) {
                ByteArrayOutputStream data = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                for (int n; (n = in.read(buf)) != -1;) {
                    if (data.size() + n > 3000000) throw new IOException("Oversized board");
                    data.write(buf, 0, n);
                }
                return new JSONObject(data.toString("UTF-8"));
            }
        } finally { connection.disconnect(); }
    }

    @Override public void onDestroy() {
        if (service == this) {
            service = null;
            session = null;
        }
        main.removeCallbacks(tick);
        if (gps != null && watching) gps.removeUpdates(this);
        if (speech != null) speech.shutdown();
        speech = null;
        network.shutdown();
        super.onDestroy();
    }

    private static RunNavigation navigation(JSONObject plan, boolean hi) throws JSONException {
        if (plan == null) return null;
        JSONArray path = plan.getJSONArray("path");
        int n = path.length();
        if (n < 2 || n > 50000) return null;
        double[] lat = new double[n], lng = new double[n];
        for (int i = 0; i < n; i++) {
            JSONArray pair = path.getJSONArray(i);
            lat[i] = pair.getDouble(0);
            lng[i] = pair.getDouble(1);
        }
        JSONArray steps = plan.getJSONArray("steps").optJSONArray(0);
        int count = steps == null ? 0 : steps.length();
        int[] offsets = new int[count];
        String[] labels = new String[count];
        for (int i = 0; i < count; i++) {
            JSONObject step = steps.getJSONObject(i);
            offsets[i] = step.optInt("offset", -1);
            labels[i] = instruction(step, hi);
        }
        return new RunNavigation(lat, lng, plan.getDouble("minutes"), offsets, labels, hi);
    }

    private static String instruction(JSONObject step, boolean hi) {
        String direction = step.optString("dir"), action;
        String type = step.optString("type");
        switch (type) {
            case "Turn":
            case "Keep":
                boolean turn = "Turn".equals(type);
                if (!"Left".equals(direction) && !"Right".equals(direction)) return null;
                boolean left = "Left".equals(direction);
                action = hi ? (left ? "बाएँ" : "दाएँ") + (turn ? " मुड़ें" : " रहें")
                    : (turn ? "Turn " : "Keep ") + (left ? "left" : "right");
                break;
            case "UTurn": action = hi ? "यू-टर्न लें" : "Make a U-turn"; break;
            case "RoundaboutEnter": action = hi ? "गोल चक्कर में प्रवेश करें" : "Enter the roundabout"; break;
            case "RoundaboutExit": action = hi ? "गोल चक्कर से बाहर निकलें" : "Leave the roundabout"; break;
            case "Exit": action = hi ? "निकास लें" : "Take the exit"; break;
            case "Ramp": action = hi ? "रैम्प लें" : "Take the ramp"; break;
            case "EnterHighway": action = hi ? "राजमार्ग पर जाएँ" : "Join the highway"; break;
            case "Continue": action = hi ? "आगे बढ़ें" : "Continue"; break;
            case "Arrive": return hi ? "गंतव्य पास है" : "Destination ahead";
            default: return null;
        }
        String road = step.optString(hi ? "hi" : "en", step.optString("en"));
        return road.isEmpty() ? action : action + ", " + road;
    }
}
