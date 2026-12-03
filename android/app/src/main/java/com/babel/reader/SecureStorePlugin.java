package com.babel.reader;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * 用 Android Keystore 加密保存小段凭据（API Key / WebDAV 密码）。
 *
 * 说明：这是“静态加密”层，解决 IndexedDB 明文落盘；Android WebView 仍会在
 * 发起请求时拿到明文，因此 Android 端的完整网络 broker 仍是后续工作。
 */
@CapacitorPlugin(name = "SecureStore")
public class SecureStorePlugin extends Plugin {
    private static final String PREFS = "babel_secure_store";
    private static final String KEY_ALIAS = "babel_secure_store_key";

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (!ks.containsAlias(KEY_ALIAS)) {
            KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            kg.init(
                new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setRandomizedEncryptionRequired(true)
                    .build()
            );
            kg.generateKey();
        }
        return (SecretKey) ks.getKey(KEY_ALIAS, null);
    }

    @PluginMethod
    public void set(PluginCall call) {
        String key = call.getString("key");
        String value = call.getString("value");
        if (value == null) value = "";
        if (key == null || key.isEmpty()) {
            call.reject("key required");
            return;
        }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            byte[] iv = cipher.getIV();
            byte[] ciphertext = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            String encoded =
                Base64.encodeToString(iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(ciphertext, Base64.NO_WRAP);
            prefs().edit().putString(key, encoded).apply();
            call.resolve(new JSObject().put("ok", true));
        } catch (Exception e) {
            call.reject("secure store unavailable");
        }
    }

    @PluginMethod
    public void get(PluginCall call) {
        String key = call.getString("key");
        String encoded = key == null ? null : prefs().getString(key, null);
        if (encoded == null || encoded.isEmpty()) {
            call.resolve(new JSObject().put("value", ""));
            return;
        }
        try {
            String[] parts = encoded.split(":", 2);
            byte[] iv = Base64.decode(parts[0], Base64.NO_WRAP);
            byte[] ciphertext = Base64.decode(parts[1], Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, iv));
            String value = new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8);
            call.resolve(new JSObject().put("value", value));
        } catch (Exception e) {
            call.reject("secure store read failed");
        }
    }

    @PluginMethod
    public void has(PluginCall call) {
        String key = call.getString("key");
        String encoded = key == null ? null : prefs().getString(key, null);
        call.resolve(new JSObject().put("value", encoded != null && !encoded.isEmpty()));
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String key = call.getString("key");
        if (key != null) prefs().edit().remove(key).apply();
        call.resolve(new JSObject().put("ok", true));
    }
}
