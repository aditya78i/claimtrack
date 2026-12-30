import { useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  TextInput,
  Alert,
  Image,
  StyleSheet,
  AppState,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  SafeAreaView,
} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { randomUUID } from 'expo-crypto';
import { drain, payload, type Draft, type Entry } from './src/queue';
import { uri, list, put, remove, persist, deletePhoto } from './src/local';

const api =
  (process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:8000').replace(
    /\/$/,
    '',
  ) + '/api/';
type Login = {
  token: string;
  user: { id: number; name: string; email: string; role: string };
};
type Claim = {
  id: number;
  merchant: string;
  status: string;
  amount_paise: number;
  spent_on: string;
};
const key = 'ct-user';
async function call(path: string, session?: Login, body?: FormData | object) {
  const multi = body instanceof FormData;
  let response: Response;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    response = await fetch(api + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(session ? { Authorization: 'Bearer ' + session.token } : {}),
        ...(!multi && body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: multi ? body : body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch {
    throw Error('Cannot reach the server. Saved items stay on this phone.');
  } finally {
    clearTimeout(timer);
  }
  const data = await response.json();
  if (!response.ok)
    throw Error(
      typeof data.detail === 'string'
        ? data.detail
        : 'Please check your details.',
    );
  return data;
}
function form(file: string) {
  const f = new FormData();
  f.append('receipt', {
    name: 'receipt.jpg',
    type: 'image/jpeg',
    uri: uri(file),
  } as any);
  return f;
}
function fresh(): Draft {
  return {
    draft_id: randomUUID(),
    merchant: '',
    amount: '',
    spent_on: new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10),
    category: 'Meals',
    note: '',
    file: '',
  };
}
function Button({
  label,
  press,
  light = false,
  disabled = false,
}: {
  label: string;
  press: () => void;
  light?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      disabled={disabled}
      onPress={press}
      style={[s.button, light && s.light, disabled && { opacity: 0.5 }]}
    >
      <Text style={{ fontWeight: '700', color: light ? '#006856' : 'white' }}>
        {label}
      </Text>
    </Pressable>
  );
}
export default function App() {
  const [session, setSession] = useState<Login | null>(null),
    [email, setEmail] = useState('employee@claimtrack.test'),
    [password, setPassword] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null),
    [entries, setEntries] = useState<Entry[]>([]),
    [claims, setClaims] = useState<Claim[]>([]);
  const [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true);
  const lock = useRef(false);
  const owner = session ? api + '|' + session.user.email : '';
  function reload() {
    setEntries(list(owner));
  }
  useEffect(() => {
    SecureStore.getItemAsync(key)
      .then((value) => {
        if (value) {
          const stored = JSON.parse(value);
          if (stored.api === api) setSession(stored.session);
        }
      })
      .catch(() => setMsg('Sign in again.'))
      .finally(() => setLoading(false));
  }, []);
  async function sync() {
    if (!session || lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const errors = await drain(
        list(owner),
        async (d) => {
          const f = form(d.file);
          f.append('payload', JSON.stringify(payload(d)));
          await call('claims', session, f);
        },
        async (d) => {
          remove(owner, d);
        },
      );
      reload();
      setClaims(await call('claims', session));
      setMsg(errors[0] || 'All queued claims synced.');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!session) return;
    reload();
    sync();
    const sub = AppState.addEventListener('change', (v) => {
      if (v === 'active') sync();
    });
    const timer = setInterval(() => {
      if (
        AppState.currentState === 'active' &&
        list(owner).some((e) => e.queued)
      )
        sync();
    }, 30000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [session]);
  async function login() {
    setBusy(true);
    try {
      const signed: Login = await call('mobile-login', undefined, {
        email,
        password,
      });
      if (signed.user.role !== 'employee') {
        await call('logout', signed, {});
        throw Error('Reviewers sign in on the web dashboard.');
      }
      await SecureStore.setItemAsync(
        key,
        JSON.stringify({ api, session: signed }),
      );
      setPassword('');
      setSession(signed);
      setMsg('');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    if (!session || lock.current) return;
    call('logout', session, {}).catch(() => {});
    await SecureStore.deleteItemAsync(key);
    setEntries([]);
    setClaims([]);
    setDraft(null);
    setSession(null);
    setMsg('');
  }
  async function pick(camera: boolean) {
    if (!session || !draft) return;
    setLoading(true);
    try {
      if (
        camera &&
        !(await ImagePicker.requestCameraPermissionsAsync()).granted
      )
        throw Error('Enable camera access or choose an image.');
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        quality: 0.68,
        allowsEditing: true,
      };
      const result = camera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled) return;
      const asset = result.assets[0];
      const edge = Math.max(asset.width, asset.height);
      const resize =
        edge > 1800
          ? [
              {
                resize:
                  asset.width > asset.height
                    ? { width: 1800 }
                    : { height: 1800 },
              },
            ]
          : [];
      const jpg = await manipulateAsync(asset.uri, resize, {
        format: SaveFormat.JPEG,
        compress: 0.86,
      });
      const file = await persist(jpg.uri, randomUUID());
      const next = { ...draft, file };
      put(owner, next, false);
      setDraft(next);
      reload();
      if (draft.file) deletePhoto(draft.file);
      try {
        const info = await call('scan', session, form(file));
        const scanned = {
          ...next,
          merchant: info.merchant || next.merchant,
          spent_on: info.spent_on || next.spent_on,
          amount: info.amount_paise
            ? (info.amount_paise / 100).toFixed(2)
            : next.amount,
        };
        put(owner, scanned, false);
        setDraft(scanned);
        setMsg('Check the scanned fields before submitting.');
      } catch {
        setMsg(
          'Saved locally. Enter the details manually if scanning is unavailable.',
        );
      }
    } catch (e) {
      Alert.alert('Receipt', (e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  function save(queued: boolean) {
    if (!draft) return;
    try {
      if (queued) payload(draft);
      put(owner, draft, queued);
      setDraft(null);
      reload();
      setMsg(queued ? 'Queued for upload.' : 'Draft saved on this device.');
      if (queued) sync();
    } catch (e) {
      Alert.alert('Check expense', (e as Error).message);
    }
  }
  const field = (label: string, k: keyof Draft) =>
    draft && (
      <View>
        <Text style={s.label}>{label}</Text>
        <TextInput
          style={s.input}
          editable={!loading}
          value={draft[k]}
          keyboardType={k === 'amount' ? 'decimal-pad' : 'default'}
          maxLength={k === 'note' ? 400 : 100}
          onChangeText={(v) => setDraft({ ...draft, [k]: v })}
        />
      </View>
    );
  return (
    <SafeAreaView style={s.base}>
      <StatusBar barStyle="dark-content" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={s.screen}
        >
          <View style={s.row}>
            <Text style={s.logo}>✓ ClaimTrack</Text>
            {session && !draft && (
              <Button label="Sign out" light disabled={busy} press={logout} />
            )}
          </View>
          {msg ? <Text style={s.info}>{msg}</Text> : null}
          {!session ? (
            <View style={s.card}>
              <Text style={s.title}>Employee sign in</Text>
              <TextInput
                style={s.input}
                placeholder="Email"
                autoCapitalize="none"
                value={email}
                onChangeText={setEmail}
              />
              <TextInput
                style={s.input}
                placeholder="Password"
                secureTextEntry
                value={password}
                onChangeText={setPassword}
              />
              <Button
                label="Sign in"
                press={login}
                disabled={busy || loading}
              />
            </View>
          ) : draft ? (
            <View style={s.card}>
              <Text style={s.title}>Expense details</Text>
              {draft.file ? (
                <Image
                  source={{ uri: uri(draft.file) }}
                  style={{ height: 150, width: '100%' }}
                  resizeMode="contain"
                />
              ) : null}
              <View style={s.row}>
                <Button
                  label="Take photo"
                  light
                  disabled={loading}
                  press={() => pick(true)}
                />
                <Button
                  label="Choose image"
                  light
                  disabled={loading}
                  press={() => pick(false)}
                />
              </View>
              {loading && <Text>Reading your receipt…</Text>}
              {field('Merchant', 'merchant')}
              {field('Amount in ₹', 'amount')}
              {field('Date • YYYY-MM-DD', 'spent_on')}
              <View style={s.row}>
                {['Travel', 'Meals', 'Office', 'Lodging', 'Other'].map((c) => (
                  <Button
                    key={c}
                    label={c}
                    light={draft.category !== c}
                    press={() => setDraft({ ...draft, category: c })}
                    disabled={loading}
                  />
                ))}
              </View>
              {field('Business purpose', 'note')}
              <Button
                label="Submit claim"
                disabled={busy || loading}
                press={() => save(true)}
              />
              <Button
                light
                label="Save draft"
                disabled={loading}
                press={() => save(false)}
              />
              <Button
                light
                label="Discard"
                disabled={loading}
                press={() => {
                  remove(owner, draft);
                  reload();
                  setDraft(null);
                }}
              />
            </View>
          ) : (
            <>
              <Text style={s.title}>My expenses</Text>
              <Text>{session.user.name}</Text>
              <View style={s.row}>
                <Button
                  label="+ New claim"
                  press={() => {
                    setMsg('');
                    setDraft(fresh());
                  }}
                />
                <Button
                  light
                  label={busy ? 'Syncing…' : 'Sync now'}
                  press={sync}
                  disabled={busy}
                />
              </View>
              {entries.map(({ draft: d, queued }) => (
                <View key={d.draft_id} style={s.card}>
                  <Text style={s.label}>
                    {d.merchant || 'Untitled'} · {queued ? 'Queued' : 'Draft'}
                  </Text>
                  {!queued ? (
                    <Button
                      label="Continue"
                      light
                      press={() => {
                        setDraft(d);
                        setMsg('');
                      }}
                    />
                  ) : (
                    <Button
                      light
                      label="Stop retrying"
                      disabled={busy}
                      press={() =>
                        Alert.alert(
                          'Remove local copy?',
                          'Check your claims first. This cannot cancel a claim already received by the server.',
                          [
                            { text: 'Keep' },
                            {
                              text: 'Remove',
                              onPress: () => {
                                remove(owner, d);
                                reload();
                              },
                            },
                          ],
                        )
                      }
                    />
                  )}
                </View>
              ))}
              {claims.map((c) => (
                <Pressable
                  style={s.card}
                  key={c.id}
                  onPress={async () => {
                    try {
                      const detail = await call('claims/' + c.id, session);
                      Alert.alert(
                        c.merchant,
                        detail.events
                          .map(
                            (e: any) =>
                              e.actor + ' • ' + e.status + ' ' + e.comment,
                          )
                          .join('\n'),
                      );
                    } catch (e) {
                      setMsg((e as Error).message);
                    }
                  }}
                >
                  <View style={s.row}>
                    <Text style={s.label}>{c.merchant}</Text>
                    <Text style={s.label}>
                      ₹{(c.amount_paise / 100).toFixed(2)}
                    </Text>
                  </View>
                  <Text style={{ color: '#426562' }}>
                    {c.spent_on} · {c.status.toUpperCase()}
                  </Text>
                </Pressable>
              ))}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  base: {
    flex: 1,
    backgroundColor: '#f1f6f6',
    paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight : 0,
  },
  screen: { padding: 20, paddingBottom: 60, gap: 14 },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  card: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#dfe9e7',
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  button: {
    backgroundColor: '#006f60',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 13,
    alignItems: 'center',
  },
  light: { backgroundColor: '#ddf3ed' },
  title: { fontSize: 25, fontWeight: '700', color: '#122f34' },
  label: { fontSize: 15, fontWeight: '600', color: '#193a40' },
  input: {
    backgroundColor: '#fff',
    borderColor: '#bed2d2',
    borderWidth: 1,
    borderRadius: 9,
    padding: 12,
    fontSize: 16,
    marginTop: 5,
  },
  info: {
    color: '#125c55',
    backgroundColor: '#def1ea',
    padding: 12,
    borderRadius: 10,
  },
  logo: { fontSize: 22, fontWeight: '800', color: '#056b5c' },
});
