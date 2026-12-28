import type { HttpRequestError } from "../../../types/http";
import { useState, useEffect } from "react";
import { useLocation, useNavigate, useSearchParams, Navigate, Link } from "react-router-dom";
import { useAuthStore } from "../../../store/useAuthStore";
import { useAuthHydrated } from "../../../hooks/useAuthHydrated";
import { useLanguageStore } from "../../../store/useLanguageStore";
import { toast } from "../../../store/useToastStore";
import { authService } from "../../../services/authService";
import { syncProfile } from "../../../services/sessionService";
import { clearAuthTransitionState, resolveSafeReturnTo } from "../../../services/sessionEvents";
import { GoogleLoginButton } from "../../../components/customer/GoogleLoginButton";
import { InterestOnboarding } from "./InterestOnboarding";
import type { User, Role } from "../../../types";
import {
  LogIn,
  Lock,
  Mail,
  Eye,
  EyeOff,
  Check,
  CheckCircle2,
  Minus,
  AlertCircle,
  WifiOff,
  Timer,
  ArrowLeft,
  Loader2,
  MailCheck,
  Info,
} from "lucide-react";

const DEFAULT_AVATARS: Record<Role, string> = {
  ADMIN: '',
  VENDOR: '',
  CUSTOMER: '',
};

function getLoginDestination(
  role: Role,
  paymentReturnTo: unknown,
  returnTo?: unknown,
  returnToUserId?: unknown,
  currentUserId?: string | null
) {
  const safeReturnTo = resolveSafeReturnTo(returnTo, role, {
    expectedUserId: typeof returnToUserId === 'string' ? returnToUserId : null,
    currentUserId: currentUserId ?? null,
  });
  if (safeReturnTo) return safeReturnTo;
  if (role === 'ADMIN') return '/admin';
  if (role === 'VENDOR') return '/vendor';
  if (typeof paymentReturnTo === 'string'
      && /^\/(?:payment\/(?:success|cancel|vnpay-return)|checkout\/result)\/?(?:\?.*)?$/.test(paymentReturnTo)) {
    return paymentReturnTo;
  }
  return '/';
}

export function Auth() {
  const { state } = useLocation();
  const paymentReturnTo: unknown = state?.paymentReturnTo;
  const returnTo: unknown = state?.returnTo ?? state?.from;
  const returnToUserId: unknown = state?.returnToUserId;
  const { language } = useLanguageStore();
  const isEn = language === 'en';

  useEffect(() => {
    clearAuthTransitionState();
  }, []);

  const [activeTab, setActiveTab] = useState<"login" | "register" | "forgot_password">("login");
  
  // Login Form States
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  
  // Register Form States
  const [regFullName, setRegFullName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirmPassword, setRegConfirmPassword] = useState("");
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirmPassword, setShowRegConfirmPassword] = useState(false);
  
  // Register Sub-step: 'form' (enter info) -> 'otp' (verify 6-digit OTP)
  const [regStep, setRegStep] = useState<"form" | "otp">("form");
  const [otpCode, setOtpCode] = useState("");
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpSessionExpiresAt, setOtpSessionExpiresAt] = useState<number | null>(null);
  const [pendingUser, setPendingUser] = useState<User | null>(null);
  const [shouldSyncFullNameAfterOtp, setShouldSyncFullNameAfterOtp] = useState(false);

  // In-Place Forgot Password States (Facebook-style recovery)
  const [forgotStep, setForgotStep] = useState<"email" | "otp" | "success">("email");
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotOtp, setForgotOtp] = useState("");
  const [forgotNewPass, setForgotNewPass] = useState("");
  const [forgotConfirmPass, setForgotConfirmPass] = useState("");
  const [showForgotNewPass, setShowForgotNewPass] = useState(false);
  const [showForgotConfirmPass, setShowForgotConfirmPass] = useState(false);
  const [forgotCooldown, setForgotCooldown] = useState(0);

  // General Feedback States
  const [banner, setBanner] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showSuccessToast, setShowSuccessToast] = useState(false);
  const [toastMessage, setToastMessage] = useState(isEn ? "Signed in successfully" : "Đăng nhập thành công");
  
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  useEffect(() => {
    // Clean residual query parameters (e.g. lingering reason or email from previous session)
    if (searchParams.has('reason') || searchParams.has('email')) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('reason');
      nextParams.delete('email');
      const newQuery = nextParams.toString();
      const cleanUrl = window.location.pathname + (newQuery ? `?${newQuery}` : '');
      window.history.replaceState(window.history.state, '', cleanUrl);
    }
  }, [searchParams]);
  const isAuthenticated = useAuthStore(state => state.isAuthenticated);
  const user = useAuthStore(state => state.user);
  const accessToken = useAuthStore(state => state.accessToken);
  const hydrated = useAuthHydrated();
  const [isAuthFlowActive, setIsAuthFlowActive] = useState(false);
  const [onboardingDestination, setOnboardingDestination] = useState<string | null>(null);
  const setAuth = useAuthStore(state => state.setAuth);
  const setPendingToken = useAuthStore(state => state.setPendingToken);

  // Auto-cleanup inconsistent session if marked authenticated without an accessToken
  useEffect(() => {
    if (hydrated && isAuthenticated && !accessToken && !isAuthFlowActive) {
      useAuthStore.getState().logout();
    }
  }, [hydrated, isAuthenticated, accessToken, isAuthFlowActive]);

  // 60-second Registration OTP cooldown ticker
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    if (otpCooldown > 0) {
      timer = setTimeout(() => setOtpCooldown(prev => prev - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [otpCooldown]);

  // 60-second Forgot Password OTP cooldown ticker
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    if (forgotCooldown > 0) {
      timer = setTimeout(() => setForgotCooldown(prev => prev - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [forgotCooldown]);

  // 15-minute OTP session expiration timer: automatically reset to register form
  useEffect(() => {
    if (regStep !== 'otp' || !otpSessionExpiresAt) return;

    const interval = setInterval(() => {
      if (Date.now() >= otpSessionExpiresAt) {
        console.warn('[Auth OTP] Phiên xác thực OTP 15 phút đã hết hạn. Đang chuyển về form đăng ký...');
        setRegStep('form');
        setOtpCode('');
        setPendingUser(null);
        setOtpSessionExpiresAt(null);
        useAuthStore.getState().logout();
        setBanner('custom_error');
        setErrorMessage(
          isEn
            ? 'Verification session expired after 15 minutes. Please register again.'
            : 'Phiên xác thực đã hết hạn sau 15 phút. Vui lòng đăng ký lại.'
        );
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [regStep, otpSessionExpiresAt, isEn]);

  // Password criteria checking for forgot password (matches BE regex)
  const forgotHasMinLength = forgotNewPass.length >= 8;
  const forgotHasLowercase = /[a-z]/.test(forgotNewPass);
  const forgotHasUppercase = /[A-Z]/.test(forgotNewPass);
  const forgotHasNumber = /[0-9]/.test(forgotNewPass);
  const forgotHasSpecial = /[@$!%*?&]/.test(forgotNewPass);
  const forgotHasOnlyAllowedChars = /^[A-Za-z\d@$!%*?&]*$/.test(forgotNewPass);
  const forgotCriteriaCount = [
    forgotHasMinLength,
    forgotHasLowercase,
    forgotHasUppercase,
    forgotHasNumber,
    forgotHasSpecial,
  ].filter(Boolean).length;

  // -------------------------------------------------------------
  // LOGIN FLOW
  // -------------------------------------------------------------
  const executeLogin = async (emailInput: string, passwordInput: string) => {
    const trimmedEmail = emailInput.trim();
    if (!trimmedEmail || !passwordInput) {
      setBanner('wrong_creds');
      setErrorMessage(
        isEn
          ? 'Please enter both your email and password.'
          : 'Vui lòng nhập đầy đủ email và mật khẩu.'
      );
      return;
    }

    setIsLoading(true);
    setBanner(null);
    setErrorMessage(null);

    try {
      const authRes = await authService.login({
        email: trimmedEmail,
        password: passwordInput,
      });

      const role = authRes.role;
      const avatarUrl = DEFAULT_AVATARS[role] || DEFAULT_AVATARS.CUSTOMER;

      const userModel: User = {
        id: authRes.userId,
        email: authRes.email,
        role: role,
        fullName: trimmedEmail.split('@')[0],
        avatarUrl: avatarUrl,
        isEmailVerified: true,
        isLocked: false,
        phone: '',
        passwordHash: '',
        locale: language,
      };

      setIsAuthFlowActive(true);
      setAuth(userModel, authRes.accessToken);
      // Replace the guessed profile (hardcoded names / email prefix) with the real one.
      await syncProfile();

      const syncedUser = useAuthStore.getState().user ?? userModel;
      const destination = getLoginDestination(
        syncedUser.role,
        paymentReturnTo,
        returnTo,
        returnToUserId,
        syncedUser.id
      );
      setToastMessage(isEn ? "Signed in successfully" : "Đăng nhập thành công");
      setShowSuccessToast(true);

      navigate(destination, { replace: true });
    } catch (caught: unknown) {
      setIsAuthFlowActive(false);
      const err = caught as HttpRequestError;
      console.error('[Auth Flow] Lỗi đăng nhập thất bại:', err instanceof Error ? err.name : "Error");

      const status = err.response?.status;
      const serverMessage = err.response?.data?.message;

      if (status === 401) {
        setBanner('wrong_creds');
        setErrorMessage(
          serverMessage ||
            (isEn
              ? 'Incorrect email or password. Please check your credentials.'
              : 'Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại thông tin.')
        );
      } else if (status === 403) {
        const errCode = (err.response?.data as { code?: string })?.code;
        if (errCode === 'EMAIL_NOT_VERIFIED') {
          console.warn('[Auth Flow] Tài khoản chưa kích hoạt email (403 Forbidden - EMAIL_NOT_VERIFIED)');
          const resData = err.response?.data as { accessToken?: string; email?: string; userId?: string };
          if (resData?.accessToken) {
            setPendingToken(resData.accessToken);
            const userModel: User = {
              id: resData?.userId || '',
              email: resData?.email || trimmedEmail,
              role: 'CUSTOMER',
              fullName: (resData?.email || trimmedEmail).split('@')[0],
              avatarUrl: DEFAULT_AVATARS.CUSTOMER,
              isEmailVerified: false,
              isLocked: false,
              phone: '',
              passwordHash: '',
              locale: language,
            };
            setPendingUser(userModel);
            setShouldSyncFullNameAfterOtp(false);
            setRegEmail(resData?.email || trimmedEmail);
            setActiveTab('register');
            setRegStep('otp');
            setOtpCooldown(60);
            setOtpSessionExpiresAt(Date.now() + 15 * 60 * 1000);
            authService.sendVerificationOtp().catch((otpErr) => {
              console.warn('[Auth Flow] Tự động gửi lại OTP thất bại:', otpErr instanceof Error ? otpErr.name : "Error");
            });
          } else {
            setBanner('custom_error');
            setErrorMessage(
              isEn
                ? 'Your email is not verified yet. Please register again or contact support to receive a verification code.'
                : 'Email chưa được xác thực. Vui lòng đăng ký lại để nhận mã OTP mới hoặc liên hệ hỗ trợ.'
            );
          }
          return;
        }
        const isLocked =
          errCode === 'USER_LOCKED' ||
          serverMessage?.toLowerCase().includes('khóa') ||
          serverMessage?.toLowerCase().includes('locked') ||
          serverMessage?.toLowerCase().includes('bị vô hiệu');
        if (isLocked) {
          setBanner('locked');
          setErrorMessage(
            isEn
              ? `Account (${trimmedEmail}) has been locked by an Administrator. Sign-in is blocked until unlocked.`
              : `Tài khoản (${trimmedEmail}) đã bị khóa bởi Quản trị viên. Hệ thống từ chối đăng nhập cho đến khi tài khoản được mở khóa.`
          );
        } else {
          setBanner('custom_error');
          setErrorMessage(
            serverMessage ||
              (isEn
                ? 'Your account is locked or does not have permission to access.'
                : 'Tài khoản của bạn đã bị khóa hoặc không có quyền truy cập.')
          );
        }
      } else if (!err.response || err.code === 'ERR_NETWORK') {
        setBanner('network_error');
        setErrorMessage(
          isEn
            ? 'Unable to connect to the server. Please check your connection and try again.'
            : 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.'
        );
      } else {
        setBanner('custom_error');
        setErrorMessage(
          serverMessage ||
            (isEn ? 'Sign-in failed. Please try again.' : 'Đăng nhập không thành công. Vui lòng thử lại.')
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeLogin(email, password);
  };

  // -------------------------------------------------------------
  // GOOGLE OAUTH2 LOGIN FLOW (POST /api/auth/oauth2/google)
  // -------------------------------------------------------------
  const handleGoogleLoginSuccess = async (credential: string) => {
    if (!credential) {
      return;
    }

    setIsLoading(true);
    setBanner(null);
    setErrorMessage(null);

    try {
      const authRes = await authService.loginWithGoogle(credential);

      let userModel: User;
      try {
        useAuthStore.getState().setPendingToken(authRes.accessToken);
        const profile = await authService.getMyProfile();
        userModel = {
          id: profile.id,
          email: profile.email,
          role: profile.role,
          fullName: profile.fullName || authRes.email.split('@')[0],
          avatarUrl: profile.avatarUrl || DEFAULT_AVATARS[profile.role] || DEFAULT_AVATARS.CUSTOMER,
          isEmailVerified: profile.isEmailVerified,
          isLocked: false,
          phone: profile.phone ?? '',
          passwordHash: '',
          locale: profile.locale || language,
        };
      } catch {
        userModel = {
          id: authRes.userId,
          email: authRes.email,
          role: authRes.role,
          fullName: authRes.email.split('@')[0],
          avatarUrl: DEFAULT_AVATARS[authRes.role] || DEFAULT_AVATARS.CUSTOMER,
          isEmailVerified: true,
          isLocked: false,
          phone: '',
          passwordHash: '',
          locale: language,
        };
      }

      setIsAuthFlowActive(true);
      setAuth(userModel, authRes.accessToken);

      const destination = getLoginDestination(
        userModel.role,
        paymentReturnTo,
        returnTo,
        returnToUserId,
        userModel.id
      );
      setToastMessage(isEn ? "Google sign-in successful" : "Đăng nhập Google thành công");
      setShowSuccessToast(true);

      if (userModel.role === 'CUSTOMER' && authRes.newAccount) {
        setOnboardingDestination(destination);
      } else {
        setTimeout(() => navigate(destination, { replace: true }), 1200);
      }
    } catch (caught: unknown) {
      setIsAuthFlowActive(false);
      const err = caught as HttpRequestError;
      console.error('[Google Auth] Lỗi đăng nhập Google thất bại:', err instanceof Error ? err.name : "Error");
      const status = err.response?.status;
      const serverMessage = err.response?.data?.message;

      if (status === 401) {
        setBanner('custom_error');
        setErrorMessage(
          serverMessage ||
            (isEn
              ? 'Google authentication token is invalid or expired.'
              : 'Mã xác thực Google không hợp lệ hoặc đã hết hạn.')
        );
      } else if (status === 403) {
        setBanner('locked');
      } else if (!err.response || err.code === 'ERR_NETWORK') {
        setBanner('network_error');
        setErrorMessage(
          isEn
            ? 'Unable to connect to the server. Please check your connection and try again.'
            : 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.'
        );
      } else {
        setBanner('custom_error');
        setErrorMessage(
          serverMessage ||
            (isEn
              ? 'Google sign-in failed. Please try again.'
              : 'Đăng nhập Google không thành công. Vui lòng thử lại.')
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  // -------------------------------------------------------------
  // REGISTER & OTP FLOW
  // -------------------------------------------------------------
  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = regEmail.trim();
    const trimmedFullName = regFullName.trim();

    if (!trimmedFullName || !trimmedEmail || !regPassword) {
      setBanner('custom_error');
      setErrorMessage(
        isEn
          ? 'Please enter your full name, email, and password.'
          : 'Vui lòng điền đầy đủ Họ và tên, Email và Mật khẩu.'
      );
      return;
    }

    if (regPassword !== regConfirmPassword) {
      setBanner('custom_error');
      setErrorMessage(
        isEn
          ? 'Password confirmation does not match.'
          : 'Mật khẩu xác nhận không khớp với mật khẩu đã nhập.'
      );
      return;
    }

    const strongPasswordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
    if (!strongPasswordRegex.test(regPassword)) {
      setBanner('custom_error');
      setErrorMessage(
        isEn
          ? 'Password must be at least 8 characters and include lowercase, uppercase, a number, and a special character (@$!%*?&).'
          : 'Mật khẩu tối thiểu 8 ký tự, gồm ít nhất 1 chữ thường, 1 chữ hoa, 1 số và 1 ký tự đặc biệt (@$!%*?&).'
      );
      return;
    }

    setIsLoading(true);
    setBanner(null);
    setErrorMessage(null);

    try {
      const authRes = await authService.register({
        email: trimmedEmail,
        password: regPassword,
      });

      const userModel: User = {
        id: authRes.userId,
        email: authRes.email,
        role: authRes.role,
        fullName: trimmedFullName || trimmedEmail.split('@')[0],
        avatarUrl: DEFAULT_AVATARS[authRes.role] || DEFAULT_AVATARS.CUSTOMER,
        isEmailVerified: false,
        isLocked: false,
        phone: '',
        passwordHash: '',
        locale: language,
      };

      setPendingUser(userModel);
      setShouldSyncFullNameAfterOtp(Boolean(trimmedFullName));
      setPendingToken(authRes.accessToken);

      try {
        await authService.sendVerificationOtp();
      } catch (otpSendErr) {
        console.warn('[Auth Register] Cảnh báo gửi OTP bước đầu:', otpSendErr instanceof Error ? otpSendErr.name : "Error");
      }

      setOtpCooldown(60);
      setOtpSessionExpiresAt(Date.now() + 15 * 60 * 1000);
      setRegStep('otp');
    } catch (caught: unknown) {
      const err = caught as HttpRequestError;
      console.error('[Auth Register] Đăng ký thất bại:', err instanceof Error ? err.name : "Error");

      const status = err.response?.status;
      const code = err.response?.data?.code;

      if (status === 409 || code === 'EMAIL_ALREADY_USED') {
        setBanner('register_error');
      } else if (status === 400) {
        setBanner('custom_error');
        setErrorMessage(
          err.response?.data?.message ||
            (isEn
              ? 'Invalid registration details. Please check your email and password.'
              : 'Dữ liệu đăng ký không hợp lệ. Vui lòng kiểm tra lại mật khẩu và email.')
        );
      } else if (!err.response || err.code === 'ERR_NETWORK') {
        setBanner('network_error');
        setErrorMessage(
          isEn
            ? 'Unable to connect to the server. Please try again.'
            : 'Không thể kết nối đến máy chủ. Vui lòng thử lại.'
        );
      } else {
        setBanner('custom_error');
        setErrorMessage(
          err.response?.data?.message ||
            (isEn ? 'Registration failed. Please try again.' : 'Đăng ký không thành công. Vui lòng thử lại.')
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (otpCooldown > 0 || isLoading) return;
    setIsLoading(true);
    setBanner(null);
    setErrorMessage(null);
    setOtpCode("");

    try {
      await authService.sendVerificationOtp();
      setOtpCooldown(60);
    } catch (caught: unknown) {
      const err = caught as HttpRequestError;
      const status = err.response?.status;
      if (status === 401) {
        setRegStep('form');
        setOtpCode('');
        setPendingUser(null);
        setOtpSessionExpiresAt(null);
        useAuthStore.getState().logout();
        setBanner('custom_error');
        setErrorMessage(
          isEn
            ? 'Verification session expired after 15 minutes. Please register again.'
            : 'Phiên xác thực đã hết hạn sau 15 phút. Vui lòng đăng ký lại.'
        );
      } else if (status === 429) {
        setErrorMessage(
          isEn
            ? 'Too many requests. Please wait for the 60-second cooldown.'
            : 'Bạn thao tác quá nhanh. Vui lòng chờ kết thúc thời gian chờ 60 giây.'
        );
        setBanner('custom_error');
      } else {
        setErrorMessage(
          err.response?.data?.message ||
            (isEn
              ? 'Unable to resend OTP right now. Please try again later.'
              : 'Không thể gửi lại mã OTP lúc này. Vui lòng thử lại sau.')
        );
        setBanner('custom_error');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOtp = otpCode.trim();
    if (cleanOtp.length !== 6) {
      setBanner('custom_error');
      setErrorMessage(
        isEn ? 'OTP code must be exactly 6 digits.' : 'Mã OTP phải bao gồm chính xác 6 chữ số.'
      );
      return;
    }

    setIsLoading(true);
    setBanner(null);
    setErrorMessage(null);

    try {
      await authService.verifyOtp({ code: cleanOtp });
      setOtpSessionExpiresAt(null);

      if (pendingUser) {
        setIsAuthFlowActive(true);
        setAuth({ ...pendingUser, isEmailVerified: true }, useAuthStore.getState().accessToken || '');
        if (shouldSyncFullNameAfterOtp && pendingUser.fullName && pendingUser.fullName.trim()) {
          try {
            await authService.updateProfile({ fullName: pendingUser.fullName.trim() });
          } catch {
            toast.warning(
              isEn
                ? 'Email verified, but your display name could not be saved. You can update it in Profile.'
                : 'Chưa lưu được họ tên sau khi kích hoạt tài khoản. Bạn có thể cập nhật lại trong trang Hồ sơ.'
            );
          }
        }
        setShouldSyncFullNameAfterOtp(false);
        await syncProfile();
      }

      const syncedUser = useAuthStore.getState().user ?? pendingUser;
      const destination = syncedUser
        ? getLoginDestination(syncedUser.role, paymentReturnTo, returnTo, returnToUserId, syncedUser.id)
        : '/';

      setToastMessage(isEn ? 'Registered & Activated successfully!' : 'Đăng ký & Kích hoạt thành công!');
      setShowSuccessToast(true);

      if (syncedUser?.role === 'CUSTOMER') {
        setOnboardingDestination(destination);
      } else {
        setTimeout(() => navigate(destination, { replace: true }), 1200);
      }
    } catch (caught: unknown) {
      setIsAuthFlowActive(false);
      const err = caught as HttpRequestError;
      console.error('[Auth OTP] Xác thực OTP thất bại:', err instanceof Error ? err.name : "Error");
      const status = err.response?.status;
      const code = err.response?.data?.code;

      if (status === 401) {
        setRegStep('form');
        setOtpCode('');
        setPendingUser(null);
        setOtpSessionExpiresAt(null);
        useAuthStore.getState().logout();
        setBanner('custom_error');
        setErrorMessage(
          isEn
            ? 'Verification session expired after 15 minutes. Please register again.'
            : 'Phiên xác thực đã hết hạn sau 15 phút. Vui lòng đăng ký lại.'
        );
      } else if (status === 400 || code === 'INVALID_OTP') {
        setBanner('custom_error');
        setErrorMessage(
          err.response?.data?.message ||
            (isEn
              ? 'OTP code is incorrect or expired (max 5 attempts). Please try again.'
              : 'Mã OTP không chính xác hoặc đã hết hạn (tối đa 5 lần thử). Vui lòng thử lại.')
        );
      } else {
        setBanner('custom_error');
        setErrorMessage(
          err.response?.data?.message ||
            (isEn ? 'OTP verification failed. Please try again.' : 'Xác thực OTP thất bại. Vui lòng thử lại.')
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  // -------------------------------------------------------------
  // IN-PLACE FORGOT PASSWORD FLOW (Facebook/Google Pattern)
  // -------------------------------------------------------------
  const handleForgotRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = forgotEmail.trim();
    if (!cleanEmail) {
      setBanner('custom_error');
      setErrorMessage(
        isEn ? 'Please enter your account email address.' : 'Vui lòng nhập địa chỉ email tài khoản.'
      );
      return;
    }

    setIsLoading(true);
    setBanner(null);
    setErrorMessage(null);

    try {
      await authService.forgotPassword(cleanEmail);
      setForgotStep('otp');
      setForgotCooldown(60);
    } catch (caught: unknown) {
      const err = caught as HttpRequestError;
      console.error('[Auth ForgotPassword] Gửi yêu cầu thất bại:', err instanceof Error ? err.name : "Error");
      const status = err.response?.status;
      if (status === 429) {
        setBanner('custom_error');
        setErrorMessage(
          isEn
            ? 'Too many requests. Please wait 1 minute before trying again.'
            : 'Bạn đã gửi yêu cầu quá nhanh. Vui lòng chờ 1 phút trước khi thử lại.'
        );
      } else {
        setBanner('custom_error');
        setErrorMessage(
          err.response?.data?.message ||
            (isEn
              ? 'Unable to send password reset request right now. Please try again later.'
              : 'Không thể gửi yêu cầu đặt lại mật khẩu lúc này. Vui lòng thử lại sau.')
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotResendOtp = async () => {
    if (forgotCooldown > 0 || isLoading) return;
    setIsLoading(true);
    setBanner(null);
    setErrorMessage(null);
    setForgotOtp('');

    try {
      await authService.forgotPassword(forgotEmail.trim());
      setForgotCooldown(60);
    } catch (caught: unknown) {
      const err = caught as HttpRequestError;
      console.error('[Auth ForgotPassword] Gửi lại mã thất bại:', err instanceof Error ? err.name : "Error");
      const status = err.response?.status;
      if (status === 429) {
        setBanner('custom_error');
        setErrorMessage(
          isEn
            ? 'Please wait for the 60-second cooldown before resending.'
            : 'Vui lòng đợi kết thúc thời gian chờ 60 giây.'
        );
      } else {
        setBanner('custom_error');
        setErrorMessage(
          err.response?.data?.message ||
            (isEn
              ? 'Unable to resend OTP code. Please try again later.'
              : 'Không thể gửi lại mã OTP. Vui lòng thử lại sau.')
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setErrorMessage(null);

    const cleanOtp = forgotOtp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setBanner('custom_error');
      setErrorMessage(
        isEn ? 'OTP code must be exactly 6 digits.' : 'Mã OTP phải bao gồm chính xác 6 chữ số.'
      );
      return;
    }

    if (forgotCriteriaCount < 5 || !forgotHasOnlyAllowedChars) {
      setBanner('custom_error');
      setErrorMessage(
        isEn
          ? 'New password must satisfy all 5 criteria and only use allowed special characters (@$!%*?&).'
          : 'Mật khẩu mới chưa đạt đủ 5 tiêu chí hoặc chứa ký tự ngoài nhóm cho phép (@$!%*?&).'
      );
      return;
    }

    if (forgotNewPass !== forgotConfirmPass) {
      setBanner('custom_error');
      setErrorMessage(
        isEn
          ? 'Confirmation password does not match the new password.'
          : 'Mật khẩu xác nhận không khớp với mật khẩu mới.'
      );
      return;
    }

    setIsLoading(true);

    try {
      await authService.resetPassword({
        email: forgotEmail.trim(),
        otp: cleanOtp,
        newPassword: forgotNewPass,
      });

      setForgotStep('success');
      setToastMessage(isEn ? 'Password reset successfully!' : 'Đặt lại mật khẩu thành công!');
      setShowSuccessToast(true);
    } catch (caught: unknown) {
      const err = caught as HttpRequestError;
      console.error('[Auth ForgotPassword] Đặt lại mật khẩu thất bại:', err instanceof Error ? err.name : "Error");
      const status = err.response?.status;
      const code = err.response?.data?.code;

      if (status === 429) {
        setBanner('custom_error');
        setErrorMessage(
          isEn
            ? 'Too many attempts. Please wait a few minutes.'
            : 'Bạn đã thao tác quá nhiều lần. Vui lòng chờ ít phút.'
        );
      } else if (code === 'AUTH_008' || err.response?.data?.message?.includes('AUTH_008')) {
        setBanner('custom_error');
        setErrorMessage(
          isEn
            ? 'OTP code was invalidated after 5 failed attempts. Please request a new code.'
            : 'Mã OTP đã bị hủy do nhập sai quá 5 lần. Vui lòng yêu cầu mã mới.'
        );
        setForgotStep('email');
      } else if (code === 'AUTH_007' || err.response?.data?.message?.includes('AUTH_007')) {
        setBanner('custom_error');
        setErrorMessage(
          isEn
            ? 'OTP code is incorrect or expired (max 5 attempts).'
            : 'Mã OTP không chính xác hoặc đã hết hạn (tối đa 5 lần thử).'
        );
      } else {
        setBanner('custom_error');
        setErrorMessage(
          err.response?.data?.message ||
            (isEn ? 'Password reset failed. Please try again.' : 'Đặt lại mật khẩu thất bại. Vui lòng thử lại.')
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  if (hydrated && isAuthenticated && user?.role && accessToken) {
    if (user.role === 'CUSTOMER' && onboardingDestination) {
      return (
        <InterestOnboarding
          key={user.id}
          userId={user.id}
          isEn={isEn}
          onContinue={() => navigate(onboardingDestination, { replace: true })}
        />
      );
    }
    if (!isAuthFlowActive) {
      return <Navigate to={getLoginDestination(user.role, paymentReturnTo, returnTo, returnToUserId, user.id)} replace />;
    }
  }

  return (
    <main className="w-full min-h-screen bg-white grid grid-cols-1 lg:grid-cols-[3fr_2fr]">
      {/* Solid Green Success Toast */}
      {showSuccessToast && (
        <aside
          role="status"
          aria-live="polite"
          className="fixed top-6 right-6 z-[9999] px-5 py-3 rounded-xl bg-emerald-600 text-white shadow-lg animate-toast-slide-in flex items-center gap-2.5 pointer-events-auto border border-white/20"
        >
          <CheckCircle2 className="w-5 h-5 text-white" />
          <span className="text-sm font-semibold tracking-wide text-white">
            {toastMessage}
          </span>
        </aside>
      )}

      {/* Left Full-Bleed Visual Panel */}
      <section
        aria-label="Giới thiệu DANASEA"
        className="hidden lg:flex relative flex-col justify-between p-12 bg-slate-900 text-white overflow-hidden"
      >
        <img
          src="/images/scenes/mykhe-danang-1.webp"
          alt="Bãi biển Mỹ Khê và bán đảo Sơn Trà, Đà Nẵng"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-slate-950/60"
        />

        <Link
          to="/"
          className="relative z-10 inline-flex items-center gap-2 self-start text-sm font-semibold text-white/90 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isEn ? 'Back to home' : 'Về trang chủ'}</span>
        </Link>

        <div className="relative z-10 max-w-md space-y-3">
          <h2 className="text-3xl font-bold leading-tight tracking-tight text-white">
            {isEn ? 'Explore Da Nang Bay' : 'Khám phá vịnh Đà Nẵng'}
          </h2>
          <p className="text-sm text-white/95 leading-relaxed">
            {isEn
              ? 'Book ocean tours online with live departure slots, digital QR tickets, and maritime safety updates.'
              : 'Đặt lịch tour biển trực tuyến với lịch khởi hành thực, vé QR điện tử và thông tin an toàn hàng hải.'}
          </p>
        </div>
      </section>

      {/* Right Full-Height Form Panel (40%) */}
      <div className="flex flex-col justify-between min-h-screen bg-white px-6 py-7 sm:px-10 lg:px-12">
        {/* Top Brand & Mode Switcher Bar */}
        <div className="w-full max-w-[400px] mx-auto flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-2 hover:opacity-85 transition-opacity"
          >
            <img
              alt="DANASEA"
              width={28}
              height={28}
              fetchPriority="high"
              decoding="async"
              className="h-7 w-7 object-contain shrink-0"
              src="/images/danasea-logo-sm.png"
            />
            <span className="text-base font-bold tracking-tight text-slate-900">
              DANASEA
            </span>
          </Link>

          <Link
            to="/"
            className="lg:hidden inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{isEn ? 'Home' : 'Trang chủ'}</span>
          </Link>
        </div>

        {/* Center Main Form Content */}
        <div className="w-full max-w-[400px] mx-auto my-auto py-8 space-y-6">
          {/* Authoritative Single H1 Title (Rule 8: Zero Redundant Subtitles) */}
          <div
            key={activeTab === "forgot_password" ? `title-forgot-${forgotStep}` : `title-${activeTab}`}
            className="animate-fade-in-up"
          >
            <h1 className="text-[26px] font-bold text-slate-900 tracking-tight leading-tight">
              {activeTab === "login"
                ? (isEn ? "Sign in" : "Đăng nhập tài khoản")
                : activeTab === "register"
                ? (isEn ? "Create DANASEA account" : "Tạo tài khoản DANASEA")
                : forgotStep === "email"
                ? (isEn ? "Reset password" : "Đặt lại mật khẩu")
                : forgotStep === "otp"
                ? (isEn ? "Reset password" : "Đặt lại mật khẩu")
                : (isEn ? "Password reset complete" : "Hoàn tất đặt lại mật khẩu")}
            </h1>
            {activeTab === "forgot_password" && forgotStep === "email" && (
              <p className="text-xs text-slate-500 leading-relaxed mt-1.5">
                {isEn
                  ? 'Enter your account email to receive a 6-digit OTP verification code.'
                  : 'Nhập địa chỉ email tài khoản để nhận mã OTP xác thực 6 chữ số.'}
              </p>
            )}
            {activeTab === "forgot_password" && forgotStep === "otp" && (
              <p className="text-xs text-slate-500 leading-relaxed mt-1.5">
                {isEn
                  ? `Enter the 6-digit code sent to ${forgotEmail} and your new password.`
                  : `Nhập mã 6 chữ số gửi đến ${forgotEmail} và mật khẩu mới.`}
              </p>
            )}
          </div>

          {/* Banner Messages */}
          {banner && (
            <div className="space-y-2">
              {banner === 'locked' && (
                <div className="p-3.5 rounded-xl bg-rose-50 text-rose-900 border border-rose-200 flex items-start gap-2.5 shadow-2xs">
                  <Lock className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-bold text-rose-900">
                      {isEn ? 'Account locked by Administrator' : 'Tài khoản bị khóa bởi Quản trị viên'}
                    </p>
                    <p className="text-xs text-rose-700 mt-0.5 leading-relaxed">
                      {errorMessage ||
                        (isEn
                          ? 'Your account has been suspended. Please contact DANASEA Administration (hotline: 1900 6868) to unlock.'
                          : 'Tài khoản của bạn đã bị tạm khóa. Vui lòng liên hệ Ban Quản trị DANASEA (hotline: 1900 6868) để được hỗ trợ mở khóa.')}
                    </p>
                  </div>
                </div>
              )}
              {banner === 'wrong_creds' && (
                <div className="p-3.5 rounded-xl bg-rose-50 text-rose-900 border border-rose-200 flex items-start gap-2.5 shadow-2xs">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-bold text-rose-900">
                      {isEn ? 'Unable to sign in' : 'Không thể đăng nhập'}
                    </p>
                    <p className="text-xs text-rose-700 mt-0.5 leading-relaxed">
                      {errorMessage ||
                        (isEn
                          ? 'Email or password is incorrect, or your account has been locked by an Administrator. Please check your credentials.'
                          : 'Email hoặc mật khẩu không chính xác, hoặc tài khoản đã bị khóa bởi Quản trị viên. Vui lòng kiểm tra lại thông tin.')}
                    </p>
                  </div>
                </div>
              )}
              {banner === 'register_error' && (
                <div className="p-3 rounded-xl bg-rose-50 text-rose-800 border border-rose-200 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-bold">
                      {isEn ? 'Email is already in use' : 'Email này đã được sử dụng'}
                    </p>
                    <p className="text-xs mt-0.5">
                      {isEn
                        ? 'This email address is already registered with DANASEA. Please sign in or use another email.'
                        : 'Địa chỉ email đã tồn tại trong hệ thống DANASEA. Vui lòng đăng nhập hoặc dùng email khác.'}
                    </p>
                  </div>
                </div>
              )}
              {banner === 'network_error' && (
                <div className="p-3 rounded-xl bg-rose-50 text-rose-800 border border-rose-200 flex items-start gap-2.5">
                  <WifiOff className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-bold">
                      {isEn ? 'Unable to connect to Backend server' : 'Không thể kết nối đến máy chủ Backend'}
                    </p>
                    <p className="text-xs mt-0.5">
                      {errorMessage ||
                        (isEn
                          ? 'Please make sure the Backend server (port 8080) is running.'
                          : 'Vui lòng kiểm tra Backend Spring Boot (cổng 8080) đã được khởi động chưa.')}
                    </p>
                  </div>
                </div>
              )}
              {banner === 'custom_error' && (
                <div className="p-3 rounded-xl bg-rose-50 text-rose-800 border border-rose-200">
                  <p className="text-xs font-medium">{errorMessage}</p>
                </div>
              )}
            </div>
          )}

          {/* TAB 1: LOGIN */}
          {activeTab === "login" && (
            <div className="space-y-4 block animate-slide-in-left">
              <form className="space-y-3.5" onSubmit={handleLoginSubmit}>
                <div className="space-y-1.5">
                  <label className="text-[13px] font-semibold text-slate-700">
                    {isEn ? 'Email address' : 'Địa chỉ Email'}
                  </label>
                  <div className="relative flex items-center">
                    <Mail className="w-4 h-4 absolute left-3.5 text-slate-500 pointer-events-none" />
                    <input 
                      value={email} 
                      onChange={e => setEmail(e.target.value)} 
                      disabled={isLoading}
                      className="w-full h-11 pl-10 pr-3 rounded-xl bg-slate-50 text-slate-900 text-sm outline-none border border-slate-200 focus:border-slate-400 focus:bg-white transition-colors placeholder:text-slate-500 disabled:opacity-60" 
                      placeholder="example@gmail.com" 
                      required 
                      type="email" 
                    />
                  </div>
                </div>
                
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[13px] font-semibold text-slate-700">{isEn ? 'Password' : 'Mật khẩu'}</label>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("forgot_password");
                        setForgotStep("email");
                        setForgotEmail(email);
                        setBanner(null);
                        setErrorMessage(null);
                      }}
                      className="text-[13px] text-slate-600 hover:text-slate-900 hover:underline cursor-pointer bg-transparent border-0 p-0 font-medium"
                    >
                      {isEn ? 'Forgot password?' : 'Quên mật khẩu?'}
                    </button>
                  </div>
                  <div className="relative flex items-center">
                    <Lock className="w-4 h-4 absolute left-3.5 text-slate-500 pointer-events-none" />
                    <input 
                      value={password} 
                      onChange={e => setPassword(e.target.value)} 
                      disabled={isLoading}
                      className="w-full h-11 pl-10 pr-11 rounded-xl bg-slate-50 text-slate-900 text-sm outline-none border border-slate-200 focus:border-slate-400 focus:bg-white transition-colors placeholder:text-slate-500 disabled:opacity-60" 
                      placeholder={isEn ? "Enter password" : "Nhập mật khẩu"} 
                      required 
                      type={showPassword ? "text" : "password"} 
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(prev => !prev)}
                      className="absolute right-3 p-1 text-slate-400 hover:text-slate-700 transition-colors flex items-center justify-center cursor-pointer focus:outline-none"
                      tabIndex={-1}
                      aria-label={showPassword ? (isEn ? "Hide password" : "Ẩn mật khẩu") : (isEn ? "Show password" : "Hiện mật khẩu")}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                
                <button 
                  className="w-full h-11 rounded-xl bg-[#0369a1] hover:bg-[#075985] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:bg-slate-100 disabled:text-slate-400 disabled:border disabled:border-slate-200/60 disabled:shadow-none disabled:cursor-not-allowed mt-1" 
                  type="submit"
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{isEn ? 'Signing in...' : 'Đang đăng nhập...'}</span>
                    </>
                  ) : (
                    <span>{isEn ? 'Sign in' : 'Đăng nhập'}</span>
                  )}
                </button>
              </form>

              {/* Divider */}
              <div className="relative my-3 flex items-center">
                <div className="flex-1 border-t border-slate-200" />
                <span className="shrink-0 px-3 text-xs text-slate-500 font-medium">
                  {isEn ? 'or continue with' : 'hoặc tiếp tục với'}
                </span>
                <div className="flex-1 border-t border-slate-200" />
              </div>

              {/* Google Sign In */}
              <GoogleLoginButton
                mode="login"
                isLoading={isLoading}
                disabled={isLoading}
                onSuccess={handleGoogleLoginSuccess}
                onError={(msg) => {
                  setBanner('custom_error');
                  setErrorMessage(msg);
                }}
              />

              <div className="pt-2 text-center">
                <p className="text-xs text-slate-600">
                  {isEn ? "Don't have an account?" : 'Chưa có tài khoản tham gia trải nghiệm?'}
                  <button
                    type="button"
                    className="text-sky-700 hover:text-sky-800 font-bold hover:underline bg-transparent border-0 cursor-pointer ml-1"
                    onClick={() => {
                      setActiveTab("register");
                      setRegStep("form");
                      setBanner(null);
                      setErrorMessage(null);
                    }}
                  >
                    {isEn ? 'Sign up now' : 'Đăng ký ngay'}
                  </button>
                </p>
              </div>
            </div>
          )}

          {/* TAB 2: REGISTER */}
          {activeTab === "register" && (
            <div key={regStep} className="space-y-3 animate-slide-in-right">
              {/* SUB-STEP 1: Registration Form */}
              {regStep === "form" && (
                <>
                  <form className="space-y-2.5" onSubmit={handleRegisterSubmit}>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700">
                        {isEn ? 'Full name' : 'Họ và tên'}
                      </label>
                      <input 
                        value={regFullName}
                        onChange={e => setRegFullName(e.target.value)}
                        disabled={isLoading}
                        required
                        className="w-full h-11 px-3 rounded-xl bg-slate-50 text-slate-900 text-sm outline-none border border-slate-200 focus:border-slate-400 focus:bg-white transition-colors placeholder:text-slate-500 disabled:opacity-60" 
                        placeholder="Nguyen Van A" 
                        type="text" 
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700">
                        {isEn ? 'Email address' : 'Địa chỉ Email'}
                      </label>
                      <input 
                        value={regEmail}
                        onChange={e => setRegEmail(e.target.value)}
                        disabled={isLoading}
                        className="w-full h-11 px-3 rounded-xl bg-slate-50 text-slate-900 text-sm outline-none border border-slate-200 focus:border-slate-400 focus:bg-white transition-colors placeholder:text-slate-500 disabled:opacity-60" 
                        placeholder="example@gmail.com" 
                        required 
                        type="email" 
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-700">
                          {isEn ? 'Password' : 'Mật khẩu'}
                        </label>
                        <div className="relative flex items-center">
                          <input 
                            value={regPassword}
                            onChange={e => setRegPassword(e.target.value)}
                            disabled={isLoading}
                            className="w-full h-11 pl-3 pr-8 rounded-xl bg-slate-50 text-slate-900 text-sm outline-none border border-slate-200 focus:border-slate-400 focus:bg-white transition-colors placeholder:text-slate-500 disabled:opacity-60" 
                            placeholder={isEn ? "Min 8 characters" : "Tối thiểu 8 ký tự"} 
                            required 
                            type={showRegPassword ? "text" : "password"} 
                          />
                          <button
                            type="button"
                            onClick={() => setShowRegPassword(prev => !prev)}
                            className="absolute right-2 p-1 text-slate-400 hover:text-slate-700 transition-colors flex items-center justify-center cursor-pointer focus:outline-none"
                            tabIndex={-1}
                            aria-label={showRegPassword ? (isEn ? "Hide password" : "Ẩn mật khẩu") : (isEn ? "Show password" : "Hiện mật khẩu")}
                          >
                            {showRegPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-700">
                          {isEn ? 'Confirm password' : 'Nhập lại mật khẩu'}
                        </label>
                        <div className="relative flex items-center">
                          <input 
                            value={regConfirmPassword}
                            onChange={e => setRegConfirmPassword(e.target.value)}
                            disabled={isLoading}
                            className="w-full h-11 pl-3 pr-8 rounded-xl bg-slate-50 text-slate-900 text-sm outline-none border border-slate-200 focus:border-slate-400 focus:bg-white transition-colors placeholder:text-slate-500 disabled:opacity-60" 
                            placeholder={isEn ? "Re-enter password" : "Xác nhận lại"} 
                            required 
                            type={showRegConfirmPassword ? "text" : "password"} 
                          />
                          <button
                            type="button"
                            onClick={() => setShowRegConfirmPassword(prev => !prev)}
                            className="absolute right-2 p-1 text-slate-400 hover:text-slate-700 transition-colors flex items-center justify-center cursor-pointer focus:outline-none"
                            tabIndex={-1}
                            aria-label={showRegConfirmPassword ? (isEn ? "Hide password" : "Ẩn mật khẩu") : (isEn ? "Show password" : "Hiện mật khẩu")}
                          >
                            {showRegConfirmPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Password Requirements Guidance */}
                    <p className="text-[11px] text-slate-500 flex items-center gap-1 leading-tight">
                      <Info className="w-3 h-3 text-slate-400 shrink-0" />
                      <span>{isEn ? 'Password 8+ chars (uppercase, lowercase, number, special char).' : 'Mật khẩu 8+ ký tự (gồm chữ hoa, thường, số và ký tự đặc biệt).'}</span>
                    </p>

                    <button 
                      className="w-full h-11 rounded-xl bg-[#0369a1] hover:bg-[#075985] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer mt-0.5 disabled:bg-slate-100 disabled:text-slate-400 disabled:border disabled:border-slate-200/60 disabled:shadow-none disabled:cursor-not-allowed" 
                      type="submit"
                      disabled={isLoading}
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{isEn ? 'Creating account...' : 'Đang xử lý đăng ký...'}</span>
                        </>
                      ) : (
                        <span>{isEn ? 'Sign up' : 'Đăng ký'}</span>
                      )}
                    </button>
                  </form>

                  {/* Divider */}
                  <div className="relative my-2 flex items-center">
                    <div className="flex-1 border-t border-slate-200" />
                    <span className="shrink-0 px-2.5 text-[11px] text-slate-500 font-medium">
                      {isEn ? 'or sign up with' : 'hoặc đăng ký bằng'}
                    </span>
                    <div className="flex-1 border-t border-slate-200" />
                  </div>

                  {/* Google Sign In */}
                  <GoogleLoginButton
                    mode="register"
                    isLoading={isLoading}
                    disabled={isLoading}
                    onSuccess={handleGoogleLoginSuccess}
                    onError={(msg) => {
                      setBanner('custom_error');
                      setErrorMessage(msg);
                    }}
                  />

                  <div className="pt-2 text-center">
                    <p className="text-xs text-slate-600">
                      {isEn ? 'Already have a DANASEA account?' : 'Đã có tài khoản DANASEA?'}
                      <button
                        type="button"
                        className="text-sky-700 hover:text-sky-800 font-bold hover:underline bg-transparent border-0 cursor-pointer ml-1"
                        onClick={() => {
                          setActiveTab("login");
                          setBanner(null);
                          setErrorMessage(null);
                        }}
                      >
                        {isEn ? 'Sign in now' : 'Đăng nhập ngay'}
                      </button>
                    </p>
                  </div>
                </>
              )}

              {/* SUB-STEP 2: OTP Verification */}
              {regStep === "otp" && (
                <div className="space-y-3">
                  <div className="text-center space-y-1">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center border border-emerald-200">
                      <MailCheck className="w-5 h-5" />
                    </div>
                    <h3 className="text-sm font-bold text-slate-900">{isEn ? 'Activate account' : 'Kích hoạt tài khoản'}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {isEn ? 'A 6-digit OTP verification code was sent to:' : 'Mã xác thực OTP (6 chữ số) đã được gửi tới địa chỉ:'} <br />
                      <span className="font-semibold text-slate-900">{regEmail}</span>
                    </p>
                  </div>

                  <form className="space-y-3" onSubmit={handleVerifyOtpSubmit}>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700 text-center block">
                        {isEn ? 'Enter 6-digit verification code' : 'Nhập mã xác thực 6 chữ số'}
                      </label>
                      <input 
                        value={otpCode}
                        onChange={e => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        disabled={isLoading}
                        maxLength={6}
                        autoFocus
                        className="w-full h-11 text-center font-mono text-xl font-bold tracking-[0.45em] rounded-xl bg-slate-50 text-slate-900 outline-none border border-slate-200 focus:border-slate-400 focus:bg-white transition-colors disabled:opacity-60" 
                        placeholder="••••••" 
                        required 
                        type="text" 
                      />
                    </div>

                    {/* Resend OTP Action */}
                    <div className="flex items-center justify-between text-xs pt-0.5">
                      <span className="text-slate-600">{isEn ? "Didn't receive the code?" : 'Chưa nhận được mã?'}</span>
                      {otpCooldown > 0 ? (
                        <span className="font-medium text-slate-500 flex items-center gap-1 font-mono">
                          <Timer className="w-3.5 h-3.5" />
                          {isEn ? `Resend in (${otpCooldown}s)` : `Gửi lại sau (${otpCooldown}s)`}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={isLoading}
                          onClick={handleResendOtp}
                          className="text-slate-900 font-bold hover:underline bg-transparent border-0 cursor-pointer disabled:opacity-50"
                        >
                          {isEn ? 'Resend OTP' : 'Gửi lại mã OTP'}
                        </button>
                      )}
                    </div>

                    <button 
                      className="w-full h-11 rounded-xl bg-[#0369a1] hover:bg-[#075985] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:bg-slate-100 disabled:text-slate-400 disabled:border disabled:border-slate-200/60 disabled:shadow-none disabled:cursor-not-allowed" 
                      type="submit"
                      disabled={isLoading || otpCode.length !== 6}
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{isEn ? 'Verifying...' : 'Đang xác nhận...'}</span>
                        </>
                      ) : (
                        <span>{isEn ? 'Confirm' : 'Xác nhận'}</span>
                      )}
                    </button>

                    <div className="text-center pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setRegStep("form");
                          setOtpCode("");
                          setPendingUser(null);
                          setOtpSessionExpiresAt(null);
                          useAuthStore.getState().logout();
                          setBanner(null);
                          setErrorMessage(null);
                        }}
                        className="text-xs text-slate-500 hover:text-slate-900 transition-colors bg-transparent border-0 cursor-pointer flex items-center justify-center gap-1 mx-auto"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Use another email address' : 'Đổi địa chỉ email khác'}</span>
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: IN-PLACE FORGOT PASSWORD (Facebook Pattern) */}
          {activeTab === "forgot_password" && (
            <div key={forgotStep} className="space-y-3.5 block animate-fade-in-up">
              {/* SUB-STEP 1: Enter Email to Find Account */}
              {forgotStep === "email" && (
                <form className="space-y-3" onSubmit={handleForgotRequestSubmit}>
                  <div className="space-y-1.5">
                    <label className="text-[13px] font-semibold text-slate-700">
                      {isEn ? 'Account email address' : 'Địa chỉ Email tài khoản'}
                    </label>
                    <div className="relative flex items-center">
                      <Mail className="w-4 h-4 absolute left-3.5 text-slate-400 pointer-events-none" />
                      <input
                        value={forgotEmail}
                        onChange={e => setForgotEmail(e.target.value)}
                        disabled={isLoading}
                        className="w-full h-11 pl-10 pr-3 rounded-xl bg-slate-50 text-slate-900 text-sm outline-none border border-slate-200 focus:border-slate-400 focus:bg-white transition-colors placeholder:text-slate-500 disabled:opacity-60"
                        placeholder="example@gmail.com"
                        required
                        type="email"
                        autoFocus
                      />
                    </div>
                  </div>

                  <div className="pt-1 space-y-3">
                    <button
                      type="submit"
                      disabled={isLoading || !forgotEmail.trim()}
                      className="w-full h-11 rounded-xl bg-[#0369a1] hover:bg-[#075985] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:bg-slate-100 disabled:text-slate-400 disabled:border disabled:border-slate-200/60 disabled:shadow-none disabled:cursor-not-allowed"
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{isEn ? 'Sending code...' : 'Đang gửi mã...'}</span>
                        </>
                      ) : (
                        <span>{isEn ? 'Send verification code' : 'Gửi mã xác nhận'}</span>
                      )}
                    </button>

                    <div className="text-center pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("login");
                          setBanner(null);
                          setErrorMessage(null);
                        }}
                        disabled={isLoading}
                        className="text-xs text-slate-500 hover:text-slate-900 transition-colors bg-transparent border-0 cursor-pointer inline-flex items-center gap-1.5 font-medium"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Back to sign in' : 'Quay lại đăng nhập'}</span>
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* SUB-STEP 2: Enter OTP & New Password */}
              {forgotStep === "otp" && (
                <form className="space-y-3" onSubmit={handleResetPasswordSubmit}>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-500 font-medium">{isEn ? 'Verification code sent to:' : 'Mã xác thực gửi tới:'}</p>
                      <p className="text-xs font-semibold text-slate-900 truncate">{forgotEmail}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotStep("email");
                        setForgotOtp("");
                        setBanner(null);
                        setErrorMessage(null);
                      }}
                      className="text-[11px] font-semibold text-sky-700 hover:text-sky-800 hover:underline shrink-0 cursor-pointer bg-transparent border-0"
                    >
                      {isEn ? 'Change email' : 'Đổi email'}
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 block">
                      {isEn ? '6-digit OTP code' : 'Mã OTP xác thực 6 chữ số'}
                    </label>
                    <input
                      value={forgotOtp}
                      onChange={e => setForgotOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      disabled={isLoading}
                      maxLength={6}
                      autoFocus
                      className="w-full h-11 text-center font-mono text-xl font-bold tracking-[0.45em] rounded-xl bg-slate-50 text-slate-900 outline-none border border-slate-200 focus:border-slate-400 focus:bg-white transition-colors disabled:opacity-60"
                      placeholder="••••••"
                      required
                      type="text"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 block">
                      {isEn ? 'New password' : 'Mật khẩu mới'}
                    </label>
                    <div className="relative flex items-center">
                      <Lock className="w-4 h-4 absolute left-3.5 text-slate-400 pointer-events-none" />
                      <input
                        value={forgotNewPass}
                        onChange={e => setForgotNewPass(e.target.value)}
                        disabled={isLoading}
                        className="w-full h-11 pl-10 pr-10 rounded-xl bg-slate-50 text-slate-900 text-sm outline-none border border-slate-200 focus:border-slate-400 focus:bg-white transition-colors placeholder:text-slate-500 disabled:opacity-60"
                        placeholder={isEn ? "Min 8 characters" : "Tối thiểu 8 ký tự"}
                        required
                        type={showForgotNewPass ? "text" : "password"}
                      />
                      <button
                        type="button"
                        onClick={() => setShowForgotNewPass(prev => !prev)}
                        className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-700 transition-colors flex items-center justify-center cursor-pointer focus:outline-none"
                        tabIndex={-1}
                        aria-label={showForgotNewPass ? (isEn ? "Hide password" : "Ẩn mật khẩu") : (isEn ? "Show password" : "Hiện mật khẩu")}
                      >
                        {showForgotNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 block">
                      {isEn ? 'Confirm new password' : 'Xác nhận mật khẩu mới'}
                    </label>
                    <div className="relative flex items-center">
                      <Lock className="w-4 h-4 absolute left-3.5 text-slate-400 pointer-events-none" />
                      <input
                        value={forgotConfirmPass}
                        onChange={e => setForgotConfirmPass(e.target.value)}
                        disabled={isLoading}
                        className="w-full h-11 pl-10 pr-10 rounded-xl bg-slate-50 text-slate-900 text-sm outline-none border border-slate-200 focus:border-slate-400 focus:bg-white transition-colors placeholder:text-slate-500 disabled:opacity-60"
                        placeholder={isEn ? "Re-enter new password" : "Nhập lại mật khẩu mới"}
                        required
                        type={showForgotConfirmPass ? "text" : "password"}
                      />
                      <button
                        type="button"
                        onClick={() => setShowForgotConfirmPass(prev => !prev)}
                        className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-700 transition-colors flex items-center justify-center cursor-pointer focus:outline-none"
                        tabIndex={-1}
                        aria-label={showForgotConfirmPass ? (isEn ? "Hide password" : "Ẩn mật khẩu") : (isEn ? "Show password" : "Hiện mật khẩu")}
                      >
                        {showForgotConfirmPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <ul className="grid grid-cols-2 gap-1.5 py-1">
                    {[
                      { label: isEn ? '8+ characters' : '8+ ký tự', met: forgotHasMinLength },
                      { label: isEn ? '1 lowercase' : '1 chữ thường', met: forgotHasLowercase },
                      { label: isEn ? '1 uppercase' : '1 chữ hoa', met: forgotHasUppercase },
                      { label: isEn ? '1 number' : '1 chữ số', met: forgotHasNumber },
                      { label: isEn ? 'Special char' : 'Ký tự đặc biệt', met: forgotHasSpecial },
                    ].map(({ label, met }) => (
                      <li key={label} className={`flex items-center gap-1.5 text-[11px] font-medium ${met ? 'text-emerald-700' : 'text-slate-700'}`}>
                        <span aria-hidden="true" className={`flex size-3.5 shrink-0 items-center justify-center rounded-full ${met ? 'bg-emerald-100' : 'bg-slate-100'}`}>
                          {met ? <Check className="size-2.5" /> : <Minus className="size-2.5" />}
                        </span>
                        <span>{label}<span className="sr-only"> {met ? (isEn ? 'Met' : 'Đã đạt') : (isEn ? 'Not met' : 'Chưa đạt')}</span></span>
                      </li>
                    ))}
                  </ul>

                  {/* Resend OTP */}
                  <div className="flex items-center justify-between text-xs pt-0.5">
                    <span className="text-slate-600">{isEn ? "Didn't receive the code?" : 'Chưa nhận được mã?'}</span>
                    {forgotCooldown > 0 ? (
                      <span className="font-medium text-slate-500 flex items-center gap-1 font-mono">
                        <Timer className="w-3.5 h-3.5" />
                        {isEn ? `Resend in (${forgotCooldown}s)` : `Gửi lại sau (${forgotCooldown}s)`}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={handleForgotResendOtp}
                        className="text-slate-900 font-bold hover:underline bg-transparent border-0 cursor-pointer disabled:opacity-50"
                      >
                        {isEn ? 'Resend OTP' : 'Gửi lại mã OTP'}
                      </button>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading || forgotOtp.length !== 6 || forgotCriteriaCount < 5}
                    className="w-full h-11 rounded-xl bg-[#0369a1] hover:bg-[#075985] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:bg-slate-100 disabled:text-slate-400 disabled:border disabled:border-slate-200/60 disabled:shadow-none disabled:cursor-not-allowed mt-1"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{isEn ? 'Confirming...' : 'Đang xác nhận...'}</span>
                      </>
                    ) : (
                      <span>{isEn ? 'Reset password' : 'Đặt lại mật khẩu'}</span>
                    )}
                  </button>

                  <div className="text-center pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("login");
                        setForgotStep("email");
                        setBanner(null);
                        setErrorMessage(null);
                      }}
                      disabled={isLoading}
                      className="text-xs text-slate-500 hover:text-slate-900 transition-colors bg-transparent border-0 cursor-pointer inline-flex items-center gap-1.5 font-medium"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Cancel and return to sign in' : 'Hủy và quay lại đăng nhập'}</span>
                    </button>
                  </div>
                </form>
              )}

              {/* SUB-STEP 3: Password Reset Success */}
              {forgotStep === "success" && (
                <div className="py-3 text-center space-y-3.5">
                  <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600 mx-auto flex items-center justify-center shadow-xs">
                    <CheckCircle2 className="w-7 h-7" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-slate-900">{isEn ? 'Password updated successfully' : 'Mật khẩu đã được cập nhật thành công'}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed max-w-xs mx-auto">
                      {isEn ? 'Your new password has been saved. You can sign in now.' : 'Tài khoản của bạn đã được thiết lập mật khẩu mới. Bạn có thể đăng nhập ngay với mật khẩu vừa tạo.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEmail(forgotEmail);
                      setPassword("");
                      setActiveTab("login");
                      setForgotStep("email");
                      setBanner(null);
                      setErrorMessage(null);
                    }}
                    className="w-full h-11 rounded-xl bg-[#0369a1] hover:bg-[#075985] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>{isEn ? 'Sign in now' : 'Đăng nhập ngay'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Legal Footer Strip */}
        <footer className="w-full max-w-[400px] mx-auto pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <span>© 2026 DANASEA</span>
          <div className="flex items-center gap-4">
            <Link to="/terms" className="hover:text-slate-800 transition-colors">
              {isEn ? 'Terms' : 'Điều khoản'}
            </Link>
            <Link to="/privacy" className="hover:text-slate-800 transition-colors">
              {isEn ? 'Privacy' : 'Bảo mật'}
            </Link>
          </div>
        </footer>
      </div>
    </main>
  );
}
