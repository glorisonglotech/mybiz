import { useState, useEffect } from 'react'
import {
  User,
  Bell,
  Shield,
  Palette,
  Globe,
  CreditCard,
  Database,
  HelpCircle,
  Save,
  Mail,
  Smartphone,
  Lock,
  Eye,
  EyeOff,
  Check,
  Download,
  Trash2,
  MessageSquare,
  ExternalLink,
  Monitor
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useAuth } from '@/context/AuthContext'
import { useAppTheme } from '@/context/ThemeContext'
import api from '@/lib/api'

/* ---------- static data ---------- */

const TABS = [
  { id: 'general', label: 'General', icon: User },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'security', label: 'Security', icon: Shield },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'billing', label: 'Billing', icon: CreditCard },
  { id: 'data', label: 'Data & privacy', icon: Database },
  { id: 'support', label: 'Support', icon: HelpCircle }
]

const INDUSTRIES = [
  ['retail', 'Retail'],
  ['services', 'Services'],
  ['manufacturing', 'Manufacturing'],
  ['technology', 'Technology'],
  ['hospitality', 'Hospitality'],
  ['healthcare', 'Healthcare'],
  ['education', 'Education'],
  ['agriculture', 'Agriculture'],
  ['other', 'Other']
]

const TIMEZONES = [
  ['Africa/Nairobi', 'East Africa Time (Kenya)'],
  ['Africa/Kampala', 'East Africa Time (Uganda)'],
  ['Africa/Dar_es_Salaam', 'East Africa Time (Tanzania)'],
  ['Africa/Lagos', 'West Africa Time'],
  ['Europe/London', 'London (GMT/BST)'],
  ['Europe/Berlin', 'Central European Time'],
  ['America/New_York', 'Eastern Time (US)'],
  ['America/Chicago', 'Central Time (US)'],
  ['America/Los_Angeles', 'Pacific Time (US)'],
  ['Asia/Dubai', 'Gulf Standard Time'],
  ['UTC', 'UTC']
]

const CURRENCIES = [
  ['KES', 'KES - Kenyan shilling'],
  ['UGX', 'UGX - Ugandan shilling'],
  ['TZS', 'TZS - Tanzanian shilling'],
  ['NGN', 'NGN - Nigerian naira'],
  ['GHS', 'GHS - Ghanaian cedi'],
  ['ZAR', 'ZAR - South African rand'],
  ['USD', 'USD - US dollar'],
  ['EUR', 'EUR - Euro'],
  ['GBP', 'GBP - British pound'],
  ['CAD', 'CAD - Canadian dollar'],
  ['AUD', 'AUD - Australian dollar']
]

const NOTIFICATION_ROWS = [
  { key: 'email', icon: Mail, title: 'Email notifications', description: 'Receive important business updates by email.' },
  { key: 'push', icon: Bell, title: 'Push notifications', description: 'Receive browser and mobile notifications.' },
  { key: 'sms', icon: Smartphone, title: 'SMS notifications', description: 'Receive important alerts by text message.' },
  { key: 'marketing', icon: Globe, title: 'Marketing communications', description: 'Receive product announcements and promotions.' }
]

const PLAN_FEATURES = [
  'Up to 100 products',
  'Basic inventory management',
  'Order management',
  'Business dashboard',
  'Basic analytics',
  'Email support'
]

/* ---------- shared styles ---------- */

const fieldClass =
  'h-11 w-full rounded-xl bg-secondary px-3 text-[15px] font-medium text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary'

const panelClass = 'rounded-2xl border border-border bg-background'

const primaryButton =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50'

const secondaryButton =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'

/* ---------- small components (defined outside so they don't remount) ---------- */

const SectionLabel = ({ children }) => (
  <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
    {children}
  </p>
)

const IconTile = ({ icon: Icon, tone = 'primary' }) => (
  <span
    aria-hidden="true"
    className={cn(
      'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
      tone === 'primary' && 'bg-accent text-primary',
      tone === 'muted' && 'bg-secondary text-muted-foreground',
      tone === 'danger' && 'bg-destructive/10 text-destructive'
    )}
  >
    <Icon className="h-5 w-5" />
  </span>
)

const SectionHeading = ({ eyebrow, title, description }) => (
  <div className="mb-6">
    {eyebrow && <SectionLabel>{eyebrow}</SectionLabel>}
    <h3 className="mt-1 text-xl font-extrabold tracking-tight text-foreground">
      {title}
    </h3>
    {description && (
      <p className="mt-1 text-sm text-muted-foreground">{description}</p>
    )}
  </div>
)

const Field = ({ id, label, hint, children }) => (
  <div>
    <label htmlFor={id} className="mb-2 block text-sm font-medium text-foreground">
      {label}
    </label>
    {children}
    {hint && <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>}
  </div>
)

const Toggle = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={onChange}
    className={cn(
      'relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background',
      checked ? 'bg-primary' : 'bg-muted'
    )}
  >
    <span
      aria-hidden="true"
      className={cn(
        'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform',
        checked ? 'translate-x-5' : 'translate-x-0.5'
      )}
    />
  </button>
)

const SettingRow = ({ icon, title, description, children }) => (
  <div className="flex items-center justify-between gap-4 py-4">
    <div className="flex min-w-0 items-start gap-3">
      {icon && <IconTile icon={icon} />}
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-foreground">{title}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
      </div>
    </div>
    {children}
  </div>
)

const SaveBar = ({ children }) => (
  <div className="mt-8 flex justify-end border-t border-border pt-5">{children}</div>
)

/* ---------- page ---------- */

function Settings() {
  const { user, isAuthenticated } = useAuth()
  const { theme, setTheme, availableThemes } = useAppTheme()

  const [activeTab, setActiveTab] = useState('general')
  const [saving, setSaving] = useState(null) // 'general' | 'notifications' | 'password' | null
  const [showPassword, setShowPassword] = useState(false)
  const [feedback, setFeedback] = useState('')

  const [notifications, setNotifications] = useState({
    email: true,
    push: true,
    sms: false,
    marketing: false
  })

  const [privacy, setPrivacy] = useState({ analytics: true, marketing: false })

  const [formData, setFormData] = useState({
    businessName: '',
    industry: 'retail',
    timezone: 'Africa/Nairobi',
    currency: 'KES',
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  })

  useEffect(() => {
    if (isAuthenticated && user) {
      setFormData(prev => ({
        ...prev,
        businessName: user.businessName || '',
        industry: user.industry || 'retail',
        timezone: user.timezone || 'Africa/Nairobi',
        currency: user.currency || 'KES'
      }))
    }
  }, [isAuthenticated, user])

  const setField = field => e =>
    setFormData(prev => ({ ...prev, [field]: e.target.value }))

  const authHeaders = () => ({
    headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
  })

  const save = async (key, request, successMessage, failMessage) => {
    if (!isAuthenticated) {
      toast.error('Log in to save settings')
      return false
    }
    setSaving(key)
    try {
      await request()
      toast.success(successMessage)
      return true
    } catch (error) {
      toast.error(error.response?.data?.message || failMessage)
      console.error(failMessage, error)
      return false
    } finally {
      setSaving(null)
    }
  }

  const handleSaveGeneral = e => {
    e.preventDefault()
    save(
      'general',
      () =>
        api.put(
          '/user/profile',
          {
            businessName: formData.businessName,
            industry: formData.industry,
            timezone: formData.timezone,
            currency: formData.currency
          },
          authHeaders()
        ),
      'General settings saved',
      'Could not save general settings'
    )
  }

  const handleSaveNotifications = () =>
    save(
      'notifications',
      () =>
        api.put(
          '/user/settings',
          { section: 'notifications', settings: notifications },
          authHeaders()
        ),
      'Notification settings saved',
      'Could not save notification settings'
    )

  const handleChangePassword = async e => {
    e.preventDefault()
    const { currentPassword, newPassword, confirmPassword } = formData

    if (!currentPassword || !newPassword || !confirmPassword) {
      toast.error('Fill in all password fields')
      return
    }
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match')
      return
    }
    if (newPassword.length < 8) {
      toast.error('Password must be at least 8 characters')
      return
    }

    const ok = await save(
      'password',
      () =>
        api.put(
          '/user/change-password',
          { currentPassword, newPassword },
          authHeaders()
        ),
      'Password changed',
      'Could not change password'
    )

    if (ok) {
      setFormData(prev => ({
        ...prev,
        currentPassword: '',
        newPassword: '',
        confirmPassword: ''
      }))
    }
  }

  const submitFeedback = () => {
    if (!feedback.trim()) {
      toast.error('Enter your feedback first')
      return
    }
    toast.info('Feedback is not connected yet')
  }

  /* ----- tab panels ----- */

  const panels = {
    general: (
      <form onSubmit={handleSaveGeneral}>
        <SectionHeading
          eyebrow="General"
          title="Business information"
          description="Your business details and regional preferences."
        />
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <Field id="businessName" label="Business name">
            <input
              id="businessName"
              type="text"
              value={formData.businessName}
              onChange={setField('businessName')}
              placeholder="Enter your business name"
              className={fieldClass}
            />
          </Field>
          <Field id="industry" label="Industry">
            <select id="industry" value={formData.industry} onChange={setField('industry')} className={fieldClass}>
              {INDUSTRIES.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </Field>
          <Field id="timezone" label="Time zone">
            <select id="timezone" value={formData.timezone} onChange={setField('timezone')} className={fieldClass}>
              {TIMEZONES.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </Field>
          <Field id="currency" label="Business currency">
            <select id="currency" value={formData.currency} onChange={setField('currency')} className={fieldClass}>
              {CURRENCIES.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </Field>
        </div>
        <SaveBar>
          <button type="submit" disabled={saving === 'general'} className={primaryButton}>
            <Save className="h-4 w-4" aria-hidden="true" />
            {saving === 'general' ? 'Saving' : 'Save changes'}
          </button>
        </SaveBar>
      </form>
    ),

    notifications: (
      <div>
        <SectionHeading
          eyebrow="Notifications"
          title="Notification preferences"
          description="Choose how and when OmniBiz contacts you."
        />
        <div className="divide-y divide-border">
          {NOTIFICATION_ROWS.map(row => (
            <SettingRow key={row.key} icon={row.icon} title={row.title} description={row.description}>
              <Toggle
                label={row.title}
                checked={notifications[row.key]}
                onChange={() =>
                  setNotifications(prev => ({ ...prev, [row.key]: !prev[row.key] }))
                }
              />
            </SettingRow>
          ))}
        </div>
        <SaveBar>
          <button type="button" onClick={handleSaveNotifications} disabled={saving === 'notifications'} className={primaryButton}>
            <Save className="h-4 w-4" aria-hidden="true" />
            {saving === 'notifications' ? 'Saving' : 'Save preferences'}
          </button>
        </SaveBar>
      </div>
    ),

    security: (
      <div>
        <SectionHeading
          eyebrow="Security"
          title="Password and access"
          description="Keep your account protected."
        />

        <form onSubmit={handleChangePassword} className="rounded-2xl bg-secondary/50 p-5">
          <div className="mb-5 flex items-center gap-3">
            <IconTile icon={Lock} />
            <div>
              <h4 className="font-semibold text-foreground">Change password</h4>
              <p className="text-sm text-muted-foreground">Use a strong password you don't use elsewhere.</p>
            </div>
          </div>

          <div className="space-y-4">
            <Field id="currentPassword" label="Current password">
              <div className="relative">
                <input
                  id="currentPassword"
                  type={showPassword ? 'text' : 'password'}
                  value={formData.currentPassword}
                  onChange={setField('currentPassword')}
                  autoComplete="current-password"
                  className={cn(fieldClass, 'bg-background pr-11')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                  aria-label={showPassword ? 'Hide passwords' : 'Show passwords'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>
            <Field id="newPassword" label="New password" hint="Use at least 8 characters.">
              <input
                id="newPassword"
                type={showPassword ? 'text' : 'password'}
                value={formData.newPassword}
                onChange={setField('newPassword')}
                autoComplete="new-password"
                className={cn(fieldClass, 'bg-background')}
              />
            </Field>
            <Field id="confirmPassword" label="Confirm new password">
              <input
                id="confirmPassword"
                type={showPassword ? 'text' : 'password'}
                value={formData.confirmPassword}
                onChange={setField('confirmPassword')}
                autoComplete="new-password"
                className={cn(fieldClass, 'bg-background')}
              />
            </Field>
          </div>

          <div className="mt-5 flex justify-end">
            <button type="submit" disabled={saving === 'password'} className={primaryButton}>
              <Lock className="h-4 w-4" aria-hidden="true" />
              {saving === 'password' ? 'Updating' : 'Update password'}
            </button>
          </div>
        </form>

        <div className="mt-5 border-t border-border">
          <SettingRow
            icon={Shield}
            title="Two-factor authentication"
            description="Add a second step to protect your sign-in."
          >
            <button type="button" onClick={() => toast.info('Two-factor setup is coming soon')} className={secondaryButton}>
              Enable
            </button>
          </SettingRow>
        </div>
      </div>
    ),

    appearance: (
      <div>
        <SectionHeading
          eyebrow="Appearance"
          title="Interface theme"
          description="Pick the theme that works best for you. It applies across the app."
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Object.entries(availableThemes).map(([key, themeData]) => {
            const selected = theme === key
            return (
              <button
                key={key}
                type="button"
                aria-pressed={selected}
                onClick={() => setTheme(key)}
                className={cn(
                  'rounded-2xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                  selected
                    ? 'border-primary bg-accent'
                    : 'border-border hover:bg-secondary'
                )}
              >
                <div className={cn('mb-3 h-24 w-full overflow-hidden rounded-xl border border-border', themeData.preview || 'bg-muted')}>
                  <div className="flex h-full gap-2 p-2">
                    <div className="w-1/4 rounded-md bg-background/80" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-2/3 rounded bg-background/80" />
                      <div className="h-8 rounded-md bg-background/60" />
                      <div className="h-6 rounded-md bg-background/60" />
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground">{themeData.name}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{themeData.description}</p>
                  </div>
                  {selected && (
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </div>
    ),

    billing: (
      <div>
        <SectionHeading
          eyebrow="Billing"
          title="Plan and invoices"
          description="Manage your subscription and billing information."
        />

        <div className="rounded-2xl bg-secondary/50 p-6">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-start">
            <div>
              <span className="inline-block rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-primary-foreground">
                Current plan
              </span>
              <h4 className="mt-3 text-2xl font-extrabold tracking-tight text-foreground">Free plan</h4>
              <p className="mt-1 text-sm text-muted-foreground">Essential tools to manage your business.</p>
            </div>
            <div className="sm:text-right">
              <p className="text-3xl font-extrabold tracking-tight text-foreground">$0</p>
              <p className="text-sm text-muted-foreground">per month</p>
            </div>
          </div>

          <ul className="mt-6 grid grid-cols-1 gap-3 border-t border-border pt-5 sm:grid-cols-2">
            {PLAN_FEATURES.map(feature => (
              <li key={feature} className="flex items-center gap-2 text-sm text-foreground">
                <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                {feature}
              </li>
            ))}
          </ul>

          <div className="mt-6">
            <button type="button" onClick={() => toast.info('Upgrade options are coming soon')} className={primaryButton}>
              Explore plans
            </button>
          </div>
        </div>

        <div className="mt-6">
          <SectionLabel>History</SectionLabel>
          <h4 className="mt-1 text-lg font-extrabold tracking-tight text-foreground">Billing history</h4>
          <div className="flex flex-col items-center py-10 text-center">
            <IconTile icon={CreditCard} tone="muted" />
            <p className="mt-3 font-semibold text-foreground">No billing history</p>
            <p className="mt-1 text-sm text-muted-foreground">Invoices appear here after your first payment.</p>
          </div>
        </div>
      </div>
    ),

    data: (
      <div>
        <SectionHeading
          eyebrow="Data & privacy"
          title="Your data"
          description="Control your data preferences and account."
        />

        <div className="divide-y divide-border">
          <SettingRow title="Analytics and usage data" description="Share anonymous usage information to help improve OmniBiz.">
            <Toggle
              label="Analytics and usage data"
              checked={privacy.analytics}
              onChange={() => setPrivacy(p => ({ ...p, analytics: !p.analytics }))}
            />
          </SettingRow>
          <SettingRow title="Marketing communications" description="Receive updates about new features and promotions.">
            <Toggle
              label="Marketing communications"
              checked={privacy.marketing}
              onChange={() => setPrivacy(p => ({ ...p, marketing: !p.marketing }))}
            />
          </SettingRow>
        </div>

        <div className="mt-6 flex items-start gap-3 border-t border-border pt-6">
          <IconTile icon={Download} />
          <div className="flex-1">
            <h4 className="font-semibold text-foreground">Export your data</h4>
            <p className="mt-1 text-sm text-muted-foreground">Request a copy of your business and account data.</p>
            <button type="button" onClick={() => toast.info('Data export is not connected yet')} className={cn(secondaryButton, 'mt-4')}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Export my data
            </button>
          </div>
        </div>

        <div className="mt-6 flex items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-5">
          <IconTile icon={Trash2} tone="danger" />
          <div className="flex-1">
            <h4 className="font-semibold text-destructive">Delete account</h4>
            <p className="mt-1 text-sm text-muted-foreground">
              Permanently delete your account and business data. This can't be undone.
            </p>
            <button
              type="button"
              onClick={() => toast.error('Account deletion requires email confirmation')}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-destructive px-4 py-2.5 text-sm font-semibold text-destructive-foreground transition-colors hover:bg-destructive/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete account
            </button>
          </div>
        </div>
      </div>
    ),

    support: (
      <div>
        <SectionHeading
          eyebrow="Support"
          title="Help and feedback"
          description="Get help or tell the OmniBiz team what you think."
        />

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-2xl bg-secondary/50 p-5">
            <IconTile icon={Mail} />
            <h4 className="mt-4 font-semibold text-foreground">Email support</h4>
            <p className="mt-1 text-sm text-muted-foreground">Contact our team about your account or business.</p>
            <a
              href="mailto:mybizsolutions@gmail.com?subject=OmniBiz%20Support%20Request"
              className={cn(secondaryButton, 'mt-5 w-full bg-background hover:bg-accent')}
            >
              <Mail className="h-4 w-4" aria-hidden="true" />
              Contact support
            </a>
          </div>

          <div className="rounded-2xl bg-secondary/50 p-5">
            <IconTile icon={HelpCircle} />
            <h4 className="mt-4 font-semibold text-foreground">Help center</h4>
            <p className="mt-1 text-sm text-muted-foreground">Find answers and guides.</p>
            <a
              href="/help"
              target="_blank"
              rel="noopener noreferrer"
              className={cn(secondaryButton, 'mt-5 w-full bg-background hover:bg-accent')}
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              Open help center
            </a>
          </div>
        </div>

        <div className="mt-6 border-t border-border pt-6">
          <div className="mb-4 flex items-center gap-3">
            <IconTile icon={Monitor} tone="muted" />
            <div>
              <h4 className="font-semibold text-foreground">System information</h4>
              <p className="text-sm text-muted-foreground">Useful details to include in a support request.</p>
            </div>
          </div>
          <dl className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {[
              ['Application version', '1.0.0'],
              ['Time zone', Intl.DateTimeFormat().resolvedOptions().timeZone],
              ['Language', navigator.language],
              ['Platform', navigator.userAgentData?.platform || navigator.platform]
            ].map(([term, value]) => (
              <div key={term}>
                <dt className="text-sm text-muted-foreground">{term}</dt>
                <dd className="mt-0.5 font-medium text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="mt-6 border-t border-border pt-6">
          <div className="mb-4 flex items-center gap-3">
            <IconTile icon={MessageSquare} />
            <div>
              <h4 className="font-semibold text-foreground">Send feedback</h4>
              <p className="text-sm text-muted-foreground">Help us improve your experience.</p>
            </div>
          </div>
          <label htmlFor="feedback" className="sr-only">Your feedback</label>
          <textarea
            id="feedback"
            value={feedback}
            onChange={e => setFeedback(e.target.value)}
            placeholder="Tell us what you think"
            className="min-h-32 w-full resize-y rounded-xl bg-secondary p-3 text-[15px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary"
          />
          <div className="mt-4 flex justify-end">
            <button type="button" onClick={submitFeedback} className={primaryButton}>
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              Send feedback
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (!isAuthenticated) {
    return (
      <div className={cn(panelClass, 'mx-auto max-w-md p-8 text-center')}>
        <div className="flex justify-center">
          <IconTile icon={Lock} tone="muted" />
        </div>
        <h2 className="mt-4 text-xl font-extrabold tracking-tight text-foreground">Log in required</h2>
        <p className="mt-2 text-sm text-muted-foreground">Log in to manage your settings.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-3xl font-extrabold tracking-tight text-foreground">Settings</h2>
        <p className="mt-1 text-muted-foreground">
          Manage your account, business preferences and app settings.
        </p>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        {/* Tab navigation, same pattern as the sidebar items */}
        <div className="w-full shrink-0 lg:sticky lg:top-24 lg:w-64">
          <div className={cn(panelClass, 'p-3')}>
            <p className="px-3 pb-2 pt-1">
              <SectionLabel>Account settings</SectionLabel>
            </p>
            <div
              role="tablist"
              aria-label="Settings sections"
              aria-orientation="vertical"
              className="flex gap-0.5 overflow-x-auto lg:flex-col lg:overflow-visible"
            >
              {TABS.map(tab => {
                const Icon = tab.icon
                const active = activeTab === tab.id
                return (
                  <button
                    key={tab.id}
                    id={`tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-controls="settings-panel"
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      'relative flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:w-full',
                      active
                        ? 'bg-accent font-semibold text-accent-foreground'
                        : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                    )}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1/2 hidden h-5 w-1 -translate-y-1/2 rounded-r-full bg-primary lg:block"
                      />
                    )}
                    <Icon className={cn('h-5 w-5 shrink-0', active && 'text-primary')} aria-hidden="true" />
                    <span className="whitespace-nowrap">{tab.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* Panel */}
        <div
          id="settings-panel"
          role="tabpanel"
          aria-labelledby={`tab-${activeTab}`}
          className={cn(panelClass, 'min-w-0 flex-1 p-5 sm:p-7')}
        >
          {panels[activeTab]}
        </div>
      </div>
    </div>
  )
}

export default Settings