import { createRoot } from 'react-dom/client';
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Check,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clock3,
  CloudUpload,
  FileCheck2,
  FileText,
  LoaderCircle,
  LogOut,
  Plane,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  ShoppingBag,
  Utensils,
  X,
} from 'lucide-react';
import './style.css';

type User = { name: string; email: string; role: 'employee' | 'manager' };
type Status = 'approved' | 'rejected' | 'pending';
type Claim = {
  id: number;
  employee: string;
  merchant: string;
  amount_paise: number;
  category: string;
  status: Status;
  note: string;
  spent_on: string;
};
type Detail = Claim & {
  events: { actor: string; created: string; status: string; comment: string }[];
};
const categories = {
  Travel: Plane,
  Meals: Utensils,
  Office: ShoppingBag,
  Lodging: Building2,
  Other: FileText,
};
const states = ['all', 'pending', 'approved', 'rejected'] as const;
const money = (p: number) =>
  '₹' +
  (p / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const day = (s: string) =>
  new Date(s.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
const today = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
const number = (id: number) => 'CT-' + String(id).padStart(4, '0');
function draftId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
const initials = (s: string) =>
  s
    .split(' ')
    .map((v) => v[0])
    .slice(0, 2)
    .join('');
async function api<T>(url: string, data?: object): Promise<T> {
  const form = data instanceof FormData;
  const res = await fetch(
    '/api/' + url,
    data
      ? {
          method: 'POST',
          body: form ? data : JSON.stringify(data),
          headers: form ? {} : { 'Content-Type': 'application/json' },
        }
      : {},
  );
  if (!res.ok) {
    if (res.status === 401 && url !== 'login')
      window.dispatchEvent(new Event('expired'));
    const detail = (await res.json().catch(() => ({}))).detail;
    throw Error(
      typeof detail === 'string'
        ? detail
        : 'Unable to complete this request. Please try again.',
    );
  }
  return res.json();
}
function Brand() {
  return (
    <div className="brand">
      <span>
        <CheckCheck size={23} />
      </span>
      ClaimTrack
    </div>
  );
}
function Login({ onLogin }: { onLogin: (user: User) => void }) {
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [demo, setDemo] = useState(false);
  useEffect(() => {
    api<{ demo: boolean }>('health')
      .then((h) => setDemo(h.demo))
      .catch(() =>
        setError('Cannot reach the API. Start the server, then reload.'),
      );
  }, []);
  async function login(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      onLogin(await api<User>('login', { email, password }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login">
      <aside>
        <Brand />
        <div className="pitch">
          <h1>
            From receipt
            <br />
            to <em>review.</em>
          </h1>
          <p>
            Capture expenses, check receipts and track every decision in one
            place.
          </p>
          <div className="ticket">
            <div className="row">
              <div className="symbol Meals">
                <Utensils />
              </div>
              <div>
                <strong>Harbour Cafe</strong>
                <small>Meals · Bengaluru</small>
              </div>
              <b>₹1,560.50</b>
            </div>
            <div className="tear" />
            <div className="row">
              <span className="pill approved">Approved</span>
              <small>Sample expense</small>
            </div>
          </div>
        </div>
        <small>ClaimTrack &nbsp; / &nbsp; Expense workspace</small>
      </aside>
      <div className="signin">
        <form onSubmit={login}>
          <div className="mobile-brand">
            <Brand />
          </div>
          <h2>Welcome back</h2>
          <p>Sign in to your expense workspace.</p>
          {demo && (
            <div className="demo">
              <small>Choose a demo account</small>
              <div className="row">
                {['employee', 'manager'].map((alias) => (
                  <button
                    key={alias}
                    className={email.startsWith(alias + '@') ? 'selected' : ''}
                    type="button"
                    onClick={() => setEmail(alias + '@claimtrack.test')}
                  >
                    {alias}
                  </button>
                ))}
              </div>
            </div>
          )}
          <label>
            Work email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="username"
              required
            />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              autoComplete="current-password"
              placeholder="Enter password"
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          {demo && (
            <small>Use the demo password from your local .env file.</small>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={17} />
          </button>
        </form>
      </div>
    </div>
  );
}
function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-label={title}
    >
      <div className="row heading">
        <h2>{title}</h2>
        <button className="icon" aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
type PanelProps = { close: () => void; done: (message: string) => void };
function NewClaim({ close, done }: PanelProps) {
  const [receipt, setReceipt] = useState<File>(),
    [scanning, setScanning] = useState(false),
    [busy, setBusy] = useState(false);
  const [merchant, setMerchant] = useState(''),
    [amount, setAmount] = useState(''),
    [date, setDate] = useState(today());
  const [error, setError] = useState(''),
    [hint, setHint] = useState(''),
    [draft] = useState(() => draftId());
  async function scan(file: File) {
    setHint('');
    setError('');
    setMerchant('');
    setAmount('');
    setDate(today());
    if (file.size > 6 * 1024 * 1024) {
      setError('Choose an image smaller than 6 MB.');
      setReceipt(undefined);
      return;
    }
    setReceipt(file);
    setScanning(true);
    const fd = new FormData();
    fd.set('receipt', file);
    try {
      const fields = await api<{
        merchant: string;
        amount_paise: number | null;
        spent_on: string | null;
      }>('scan', fd);
      setMerchant(fields.merchant);
      setAmount(
        fields.amount_paise ? (fields.amount_paise / 100).toFixed(2) : '',
      );
      setDate(fields.spent_on || today());
      setHint('Review the scanned details before submitting.');
    } catch (e) {
      setHint(
        'Could not scan. Check the photo and enter your details manually.',
      );
    } finally {
      setScanning(false);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!receipt) return;
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    const form = new FormData();
    form.set(
      'payload',
      JSON.stringify({
        merchant,
        spent_on: date,
        amount_paise: Math.round(Number(amount) * 100),
        draft_id: draft,
        category: fields.category,
        note: fields.note,
      }),
    );
    form.set('receipt', receipt);
    setBusy(true);
    try {
      const c = await api<Claim>('claims', form);
      done(number(c.id) + ' submitted for review.');
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal title="New claim" close={() => !busy && close()}>
      <form onSubmit={submit}>
        <label className="drop">
          <CloudUpload />
          {scanning ? 'Scanning receipt…' : receipt?.name || 'Upload a receipt'}
          <small>JPEG, PNG or WebP · Up to 6 MB</small>
          <input
            aria-label="Upload receipt"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={scanning || busy}
            onChange={(e) => e.target.files?.[0] && scan(e.target.files[0])}
          />
        </label>
        {hint && <p className="hint">{hint}</p>}
        <fieldset disabled={scanning || busy}>
          <label>
            Merchant
            <input
              value={merchant}
              maxLength={100}
              required
              onChange={(e) => setMerchant(e.target.value)}
            />
          </label>
          <div className="pair">
            <label>
              Amount (₹)
              <input
                inputMode="decimal"
                type="number"
                min=".01"
                step=".01"
                max="1000000"
                value={amount}
                required
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <label>
              Expense date
              <input
                type="date"
                required
                max={today()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          </div>
          <label>
            Category
            <select name="category">
              {Object.keys(categories).map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Business purpose
            <input
              name="note"
              maxLength={400}
              placeholder="Add context for your reviewer"
            />
          </label>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <button
          className="primary wide"
          disabled={busy || scanning || !receipt}
        >
          {busy ? 'Submitting…' : 'Submit claim'}
          <ArrowRight size={17} />
        </button>
      </form>
    </Modal>
  );
}
function Review({
  claim,
  manager,
  close,
  done,
}: PanelProps & { claim: Claim; manager: boolean }) {
  const url = 'claims/' + claim.id;
  const [data, setData] = useState<Detail>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [note, setNote] = useState('');
  useEffect(() => {
    api<Detail>(url)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [url]);
  async function decide(status: Status) {
    if (status === 'rejected' && !note.trim()) {
      setError('Add a reason for rejecting this claim.');
      return;
    }
    setBusy(true);
    try {
      await api(url + '/decision', { status, comment: note });
      done(number(claim.id) + ' ' + status + '.');
    } catch (e) {
      setError((e as Error).message);
      api<Detail>(url)
        .then(setData)
        .catch(() => {});
      setBusy(false);
    }
  }
  return (
    <Modal
      title={number(claim.id) + ' · ' + claim.merchant}
      close={() => !busy && close()}
    >
      <div className="row">
        <h2>{money(claim.amount_paise)}</h2>
        <span className={'pill ' + (data || claim).status}>
          {(data || claim).status}
        </span>
      </div>
      <p>
        {claim.employee} · {claim.category} · {day(claim.spent_on)}
      </p>
      {claim.note && <p className="note">{claim.note}</p>}
      <a href={'/api/' + url + '/receipt'} target="_blank" rel="noreferrer">
        <img alt="Receipt" src={'/api/' + url + '/receipt'} />
        <span className="row">
          Open full receipt <ArrowUpRight size={15} />
        </span>
      </a>
      <h3>Activity</h3>
      {data?.events.map((e) => (
        <div key={e.status} className="activity">
          <b>{e.actor}</b> {e.status} ·{' '}
          {new Date(e.created).toLocaleString('en-IN')}
          {e.comment && <div>{e.comment}</div>}
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
      {manager && data?.status === 'pending' && (
        <>
          <label>
            Review note
            <input
              value={note}
              maxLength={400}
              placeholder="Required for rejection"
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="pair">
            <button
              className="danger"
              disabled={busy}
              onClick={() => decide('rejected')}
            >
              <X size={16} /> Reject
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => decide('approved')}
            >
              <Check size={17} /> Approve
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
function Dashboard({ user, logout }: { user: User; logout: () => void }) {
  const manager = user.role === 'manager';
  const [claims, setClaims] = useState<Claim[]>([]),
    [filter, setFilter] = useState<(typeof states)[number]>('all'),
    [query, setQuery] = useState('');
  const [panel, setPanel] = useState<Claim | 'new' | null>(null),
    [notice, setNotice] = useState(''),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);
  async function refresh() {
    setLoading(true);
    setError('');
    try {
      setClaims(await api('claims'));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => setNotice(''), 3800);
      return () => clearTimeout(t);
    }
  }, [notice]);
  const grouped = (s: string) =>
    claims.filter((c) => s === 'all' || c.status === s);
  const rows = grouped(filter).filter((c) =>
    [c.employee, c.merchant, c.category, number(c.id)]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase().trim()),
  );
  function done(message: string) {
    setPanel(null);
    setNotice(message);
    refresh();
    setFilter('all');
    setQuery('');
  }
  return (
    <>
      <header>
        <nav>
          <Brand />
          <div className="identity">
            <span className="avatar">{initials(user.name)}</span>
            <div>
              <b>{user.name}</b>
              <small>{manager ? 'Manager' : 'Employee'}</small>
            </div>
            <button
              aria-label="Sign out"
              title="Sign out"
              className="icon"
              onClick={logout}
            >
              <LogOut size={18} />
            </button>
          </div>
        </nav>
      </header>
      <main>
        <div className="row intro">
          <div>
            <h1>{manager ? 'Team expenses' : 'My expenses'}</h1>
            <p>
              {manager
                ? 'Review receipts and manage your team’s claims.'
                : 'Submit receipts and track your reimbursements.'}
            </p>
          </div>
          <div className="row">
            <button
              aria-label="Refresh"
              className="icon"
              onClick={refresh}
              disabled={loading}
            >
              {loading ? <LoaderCircle /> : <RefreshCw size={17} />}
            </button>
            {!manager && (
              <button className="primary" onClick={() => setPanel('new')}>
                <Plus size={18} />
                New claim
              </button>
            )}
          </div>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="metrics">
          {states.map((s, i) => {
            const subset = grouped(s);
            const Icon = [ReceiptText, Clock3, CircleCheck, CircleX][i];
            return (
              <button
                key={s}
                className={'metric ' + s}
                onClick={() => setFilter(s)}
              >
                <span className="row">
                  <Icon size={18} />
                  {['Total claimed', 'Pending', 'Approved', 'Rejected'][i]}
                </span>
                <strong>
                  {money(subset.reduce((n, c) => n + c.amount_paise, 0))}
                </strong>
                <small>
                  {subset.length} {subset.length === 1 ? 'claim' : 'claims'}
                </small>
              </button>
            );
          })}
        </div>
        <section className="list">
          <div className="toolbar">
            <div className="tabs">
              {states.map((s) => (
                <button
                  key={s}
                  aria-pressed={s === filter}
                  onClick={() => setFilter(s)}
                >
                  {s === 'all' ? 'All claims' : s}
                </button>
              ))}
            </div>
            <div className="search">
              <Search size={17} />
              <input
                type="search"
                aria-label="Search claims"
                placeholder="Search claims"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>
          <div className="grid columns">
            <span>Expense</span>
            <span>{manager ? 'Employee' : 'Category'}</span>
            <span>Spent on</span>
            <span>Amount</span>
            <span>Status</span>
            <span />
          </div>
          {rows.map((c) => {
            const Icon =
              categories[c.category as keyof typeof categories] || FileText;
            return (
              <button
                key={c.id}
                className="grid item"
                onClick={() => setPanel(c)}
              >
                <span className="row title">
                  <span className={'symbol ' + c.category}>
                    <Icon size={19} />
                  </span>
                  <span>
                    <b>{c.merchant}</b>
                    <small>
                      {number(c.id)}
                      {manager ? ' · ' + c.category : ''}
                    </small>
                  </span>
                </span>
                <span className="person">
                  {manager ? c.employee : c.category}
                </span>
                <span className="date">{day(c.spent_on)}</span>
                <b className="price">{money(c.amount_paise)}</b>
                <span className={'pill ' + c.status}>{c.status}</span>
                <ChevronRight size={16} />
              </button>
            );
          })}
          {!rows.length && (
            <div className="empty">
              <FileCheck2 />
              <h3>
                {loading
                  ? 'Loading…'
                  : claims.length
                    ? 'No matching claims'
                    : 'No claims yet'}
              </h3>
              {!loading && claims.length > 0 && (
                <button
                  onClick={() => {
                    setFilter('all');
                    setQuery('');
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          )}
          <footer>
            Showing {rows.length} of {claims.length} claims
          </footer>
        </section>
      </main>
      {notice && (
        <div role="status">
          <CircleCheck size={18} />
          {notice}
        </div>
      )}
      {panel === 'new' ? (
        <NewClaim close={() => setPanel(null)} done={done} />
      ) : (
        panel && (
          <Review
            close={() => setPanel(null)}
            done={done}
            claim={panel}
            manager={manager}
          />
        )
      )}
    </>
  );
}
function App() {
  const [user, setUser] = useState<User | null | undefined>();
  useEffect(() => {
    api<User>('me')
      .then(setUser)
      .catch(() => setUser(null));
    window.addEventListener('expired', () => setUser(null));
  }, []);
  if (user === undefined) return null;
  return user ? (
    <Dashboard
      user={user}
      logout={async () => {
        try {
          await api('logout', {});
          setUser(null);
        } catch {
          alert('Could not sign out. Try again.');
        }
      }}
    />
  ) : (
    <Login onLogin={setUser} />
  );
}
createRoot(document.getElementById('root')!).render(<App />);
