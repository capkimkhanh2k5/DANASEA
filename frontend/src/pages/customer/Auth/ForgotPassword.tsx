import type { HttpRequestError } from "../../../types/http";
import React, { useState, useEffect } from "react";
import { useNavigate, Navigate } from "react-router-dom";
import { authService } from "../../../services/authService";
import { useAuthStore } from "../../../store/useAuthStore";
import { useAuthHydrated } from "../../../hooks/useAuthHydrated";
import { useLanguageStore } from "../../../store/useLanguageStore";
import {
  KeyRound,
  ShieldCheck,
  Clock,
  ShieldAlert,
  Headphones,
  AlertCircle,
  Mail,
  ArrowRight,
  ArrowLeft,
  Pencil,
  Hash,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  XCircle,
  LogIn,
  RotateCcw,
  Loader2,
} from "lucide-react";

export function ForgotPassword() {
  const { language } = useLanguageStore();
  const isEn = language === 'en';

  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const accessToken = useAuthStore((state) => state.accessToken);
  const hydrated = useAuthHydrated();

  // Step 1: Nhập email -> Step 2: Nhập OTP & Mật khẩu mới -> Step 3: Thành công (hoặc Step 4: OTP bị khóa / hết hạn)
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [timer, setTimer] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  // Passwords
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);

  const navigate = useNavigate();

  // Timer countdown for Resend OTP (60s cooldown to respect Bucket4j rate limits)
  useEffect(() => {
    let interval: ReturnType<typeof setTimeout> | null = null;
    if (timer > 0) {
      interval = setTimeout(() => {
        setTimer((prev) => prev - 1);
      }, 1000);
    }
    return () => {
      if (interval) clearTimeout(interval);
    };
  }, [timer]);

  // Handle Step 1: Request Password Reset
  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMsg(isEn ? "Please enter your account email address." : "Vui lòng nhập địa chỉ email tài khoản.");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg("");

    try {
      if (import.meta.env.DEV) {
        console.log("[ForgotPassword] Submitting forgot-password request");
      }
      await authService.forgotPassword(cleanEmail);
      // Theo Anti-Enumeration Defense của Backend, dù email tồn tại hay không đều trả về 200 OK
      setStep(2);
      setTimer(60); // 60s cooldown
    } catch (caught: unknown) {
      const err = caught as HttpRequestError;
      if (import.meta.env.DEV) {
        console.error("[ForgotPassword] Request failed:", err);
      }
      const status = err.response?.status;
      if (status === 429) {
        setErrorMsg(isEn ? "Too many requests. Please wait 1 minute before trying again." : "Bạn đã gửi yêu cầu quá nhanh. Vui lòng chờ 1 phút trước khi thử lại.");
      } else {
        setErrorMsg(err.response?.data?.message || (isEn ? "Unable to send password reset request right now. Please try again later." : "Không thể gửi yêu cầu đặt lại mật khẩu lúc này. Vui lòng thử lại sau."));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Resend OTP in Step 2
  const handleResend = async () => {
    if (timer > 0 || isSubmitting) return;
    setIsSubmitting(true);
    setErrorMsg("");
    setOtp(""); // Reset ô nhập OTP

    try {
      if (import.meta.env.DEV) {
        console.log("[ForgotPassword] Resending OTP request");
      }
      await authService.forgotPassword(email.trim());
      setTimer(60);
    } catch (caught: unknown) {
      const err = caught as HttpRequestError;
      if (import.meta.env.DEV) {
        console.error("[ForgotPassword] Resend failed:", err);
      }
      const status = err.response?.status;
      if (status === 429) {
        setErrorMsg(isEn ? "Please wait until the countdown ends before requesting a new code." : "Vui lòng đợi kết thúc thời gian chờ trước khi gửi lại mã.");
      } else {
        setErrorMsg(err.response?.data?.message || (isEn ? "Unable to resend OTP code. Please try again later." : "Không thể gửi lại mã OTP. Vui lòng thử lại sau."));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Password criteria checking according to backend regex:
  // ^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$
  const hasMinLength = newPass.length >= 8;
  const hasLowercase = /[a-z]/.test(newPass);
  const hasUppercase = /[A-Z]/.test(newPass);
  const hasNumber = /[0-9]/.test(newPass);
  const hasSpecial = /[@$!%*?&]/.test(newPass);
  const hasOnlyAllowedChars = /^[A-Za-z\d@$!%*?&]*$/.test(newPass);

  const passedCriteria = [hasMinLength, hasLowercase, hasUppercase, hasNumber, hasSpecial].filter(Boolean).length;

  const getStrengthLabel = () => {
    if (newPass.length === 0) return isEn ? "Not entered" : "Chưa nhập";
    if (passedCriteria <= 2) return isEn ? "Very weak" : "Rất yếu";
    if (passedCriteria === 3) return isEn ? "Medium" : "Trung bình";
    if (passedCriteria === 4) return isEn ? "Fairly safe" : "Khá an toàn";
    return isEn ? "Very strong" : "Rất mạnh";
  };

  // Handle Step 2: Reset Password Submit
  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    const cleanOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setErrorMsg(isEn ? "OTP code must be exactly 6 digits." : "Mã OTP phải bao gồm chính xác 6 chữ số.");
      return;
    }

    if (passedCriteria < 5 || !hasOnlyAllowedChars) {
      setErrorMsg(
        isEn
          ? "New password must meet all 5 criteria and only use allowed special characters (@$!%*?&)."
          : "Mật khẩu mới chưa đạt đủ 5 tiêu chí hoặc chứa ký tự đặc biệt không được hỗ trợ (chỉ dùng @$!%*?&)."
      );
      return;
    }

    if (newPass !== confirmPass) {
      setErrorMsg(isEn ? "Password confirmation does not match!" : "Mật khẩu xác nhận không khớp!");
      return;
    }

    setIsSubmitting(true);

    try {
      if (import.meta.env.DEV) {
        console.log("[ForgotPassword] Verifying OTP & resetting password");
      }
      await authService.resetPassword({
        email: email.trim(),
        otp: cleanOtp,
        newPassword: newPass,
      });

      if (import.meta.env.DEV) {
        console.log("[ForgotPassword] Password reset succeeded");
      }
      setStep(3); // Chuyển sang màn Thành công
    } catch (caught: unknown) {
      const err = caught as HttpRequestError;
      if (import.meta.env.DEV) {
        console.error("[ForgotPassword] Reset failed:", err);
      }
      const status = err.response?.status;
      const code = err.response?.data?.code;

      if (status === 429) {
        setErrorMsg(isEn ? "Too many attempts. Please wait a few minutes." : "Bạn đã thử quá số lần quy định. Vui lòng chờ ít phút.");
      } else if (code === "AUTH_008" || err.response?.data?.message?.includes("AUTH_008")) {
        // Quá 5 lần thử sai -> Mã OTP bị hủy
        setStep(4);
      } else if (code === "AUTH_007" || err.response?.data?.message?.includes("AUTH_007")) {
        setErrorMsg(isEn ? "OTP code is incorrect or expired (max 5 attempts). Please check again." : "Mã OTP không chính xác hoặc đã hết hạn (tối đa 5 lần thử). Vui lòng kiểm tra lại.");
      } else {
        setErrorMsg(err.response?.data?.message || (isEn ? "Authentication failed. Please check your OTP code and password." : "Xác thực thất bại. Vui lòng kiểm tra lại mã OTP và mật khẩu."));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // If already logged in, redirect to in-app change password or portal home
  if (hydrated && isAuthenticated && user?.role && accessToken) {
    return <Navigate to={user.role === 'VENDOR' ? '/vendor' : user.role === 'ADMIN' ? '/admin' : '/profile/change-password'} replace />;
  }

  return (
    <main className="w-full min-h-screen pt-24 pb-16 bg-slate-50 flex flex-col justify-center items-center">
      <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 flex flex-col gap-6">
        
        {/* Top Flow Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 bg-white px-5 py-4 rounded-2xl shadow-xs border border-slate-200/80">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-slate-900 flex items-center justify-center text-white shadow-xs">
              <KeyRound className="w-5 h-5 text-white" />
            </div>
            <div>
              <span className="font-bold text-slate-900 text-sm sm:text-base block">DANASEA Security Portal</span>
              <span className="text-[13px] text-slate-500">
                {isEn ? "Maritime account recovery & credential protection" : "Khôi phục quyền truy cập & bảo mật tài khoản hàng hải"}
              </span>
            </div>
          </div>

          {/* Progress Indicator */}
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <span className={`px-2.5 py-1 rounded-lg transition-colors ${step === 1 ? "bg-slate-900 text-white font-bold" : "bg-slate-100 text-slate-600"}`}>
              {isEn ? "1. Send OTP" : "1. Gửi mã OTP"}
            </span>
            <span className="text-slate-300">/</span>
            <span className={`px-2.5 py-1 rounded-lg transition-colors ${step === 2 ? "bg-slate-900 text-white font-bold" : "bg-slate-100 text-slate-600"}`}>
              {isEn ? "2. Reset Password" : "2. Đổi mật khẩu"}
            </span>
            <span className="text-slate-300">/</span>
            <span className={`px-2.5 py-1 rounded-lg transition-colors ${step === 3 ? "bg-emerald-600 text-white font-bold" : "bg-slate-100 text-slate-600"}`}>
              {isEn ? "3. Completed" : "3. Hoàn tất"}
            </span>
          </div>
        </div>

        {/* Main Layout Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          
          {/* Left Column: Maritime Brand Security Story (Desktop only) */}
          <div className="lg:col-span-5 hidden lg:flex flex-col justify-between rounded-2xl bg-white border border-slate-200/80 shadow-xs p-6 relative overflow-hidden">
            <div className="flex flex-col gap-4">
              <div className="inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold text-xs">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>{isEn ? "Account Security Shield" : "Hệ thống bảo mật tài khoản"}</span>
              </div>
              
              <h2 className="text-xl sm:text-[22px] font-bold text-slate-900 tracking-tight leading-snug">
                {isEn ? "DANASEA Account Recovery Protocol" : "Quy trình khôi phục tài khoản DANASEA"}
              </h2>
              
              <p className="text-[13px] text-slate-600 leading-relaxed">
                {isEn
                  ? "Our 2-step verification protocol uses time-limited OTP tokens and auto-locks after 5 failed attempts to protect your maritime account."
                  : "Quy trình áp dụng mã OTP bảo mật 2 lớp có thời hạn và tự động khóa sau 5 lần thử sai để bảo vệ an toàn tài khoản của bạn."}
              </p>

              {/* Trust List */}
              <div className="flex flex-col gap-2.5 pt-1">
                <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <Clock className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-slate-900">
                      {isEn ? "Secure OTP Expiration" : "Thời hạn mã OTP an toàn"}
                    </span>
                    <span className="text-xs text-slate-500">
                      {isEn ? "Valid for 15 minutes, auto-expires after 5 failed attempts" : "Mã có hiệu lực trong 15 phút và tự hủy sau 5 lần thử sai"}
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <ShieldAlert className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-slate-900">
                      {isEn ? "Revoke Prior Sessions" : "Thu hồi phiên đăng nhập cũ"}
                    </span>
                    <span className="text-xs text-slate-500">
                      {isEn ? "Automatically logs out all other devices upon password update" : "Tự động vô hiệu hóa các thiết bị khác ngay khi đổi mật khẩu"}
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <Headphones className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-slate-900">
                      {isEn ? "24/7 Support Assistance" : "Hỗ trợ khẩn cấp 24/7"}
                    </span>
                    <span className="text-xs text-slate-500">
                      {isEn ? "Dedicated support channel for travelers experiencing login issues" : "Kênh hotline hỗ trợ du khách gặp sự cố đăng nhập"}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Dynamic Flow Panels */}
          <div className="lg:col-span-7 flex flex-col justify-center w-full max-w-xl mx-auto lg:max-w-none">
            
            {/* Error Banner */}
            {errorMsg && (
              <div className="mb-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="font-medium">{errorMsg}</span>
              </div>
            )}

            {/* =========================================================================
                STEP 1: Request Password Recovery OTP
               ========================================================================= */}
            {step === 1 && (
              <div className="w-full bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 sm:p-8">
                <h1 className="text-xl sm:text-[22px] font-bold text-slate-900 mb-1.5">
                  {isEn ? "Recover Account Password" : "Khôi phục mật khẩu tài khoản"}
                </h1>
                
                <p className="text-[13px] text-slate-600 mb-5 leading-relaxed">
                  {isEn
                    ? "Enter the email associated with your DANASEA account to receive a 6-digit OTP verification code."
                    : "Nhập địa chỉ email liên kết với tài khoản DANASEA của bạn để nhận mã xác minh OTP 6 chữ số."}
                </p>

                <form className="flex flex-col gap-4" onSubmit={handleRequestSubmit}>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[13px] font-semibold text-slate-700" htmlFor="recovery-email">
                      {isEn ? "Email address" : "Địa chỉ email"}
                    </label>
                    <div className="relative flex items-center">
                      <Mail className="w-4 h-4 absolute left-3.5 text-slate-400 pointer-events-none" />
                      <input
                        className="w-full h-11 pl-10 pr-3.5 bg-slate-50 border border-slate-200 text-slate-900 rounded-xl outline-none focus:bg-white focus:border-slate-400 transition text-sm font-medium"
                        id="recovery-email"
                        placeholder="example@gmail.com"
                        required
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        disabled={isSubmitting}
                      />
                    </div>
                  </div>

                  <button
                    className="w-full h-11 rounded-xl bg-[#0369a1] hover:bg-[#075985] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-xs cursor-pointer disabled:bg-slate-100 disabled:text-slate-400 disabled:border disabled:border-slate-200/60 disabled:shadow-none disabled:cursor-not-allowed mt-1"
                    type="submit"
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{isEn ? "Processing..." : "Đang xử lý..."}</span>
                      </>
                    ) : (
                      <>
                        <span>{isEn ? "Send OTP verification code" : "Gửi mã OTP xác nhận"}</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>

                  <div className="flex items-center justify-center gap-1.5 pt-2 text-[13px] text-slate-600">
                    <span>{isEn ? "Remembered your password?" : "Bạn đã nhớ lại mật khẩu?"}</span>
                    <button
                      type="button"
                      className="font-bold text-slate-900 hover:underline inline-flex items-center gap-1 cursor-pointer bg-transparent border-0"
                      onClick={() => navigate("/auth")}
                    >
                      <span>{isEn ? "Sign in" : "Đăng nhập"}</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* =========================================================================
                STEP 2: Enter 6-digit OTP & New Password
               ========================================================================= */}
            {step === 2 && (
              <div className="w-full bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 sm:p-8">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h2 className="text-base font-bold text-slate-900">
                    {isEn ? "Verify OTP & Reset Password" : "Xác thực OTP và đổi mật khẩu"}
                  </h2>
                  <button
                    type="button"
                    onClick={() => { setStep(1); setErrorMsg(""); }}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer flex items-center gap-1 bg-transparent border-0"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>{isEn ? "Change email" : "Đổi email"}</span>
                  </button>
                </div>

                <h1 className="text-xl sm:text-[22px] font-bold text-slate-900 mb-1">
                  {isEn ? "Create New Password" : "Thiết lập mật khẩu mới"}
                </h1>
                
                <p className="text-[13px] text-slate-600 mb-4 leading-relaxed">
                  {isEn
                    ? <>A 6-digit verification code has been sent to <strong className="text-slate-900">{email}</strong>. Please check your inbox.</>
                    : <>Mã xác nhận 6 số đã được gửi tới <strong className="text-slate-900">{email}</strong>. Vui lòng kiểm tra hộp thư đến.</>}
                </p>

                <form className="flex flex-col gap-3.5" onSubmit={handlePasswordSubmit}>
                  {/* OTP 6 digits input */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[13px] font-semibold text-slate-700" htmlFor="otp-input">
                        {isEn ? "OTP Verification Code (6 digits)" : "Mã xác nhận OTP (6 chữ số)"}
                      </label>
                      <button
                        type="button"
                        onClick={handleResend}
                        disabled={timer > 0 || isSubmitting}
                        className={`text-xs font-bold transition-colors cursor-pointer bg-transparent border-0 ${timer > 0 ? "text-slate-400 cursor-not-allowed" : "text-[#0284c7] hover:underline"}`}
                      >
                        {timer > 0
                          ? (isEn ? `Resend code in (${timer}s)` : `Gửi lại mã sau (${timer}s)`)
                          : (isEn ? "Resend OTP code" : "Gửi lại mã OTP")}
                      </button>
                    </div>
                    <div className="relative flex items-center">
                      <Hash className="w-4 h-4 absolute left-3.5 text-slate-400 pointer-events-none" />
                      <input
                        className="w-full h-11 pl-10 pr-3.5 bg-slate-50 border border-slate-200 text-slate-900 rounded-xl outline-none focus:bg-white focus:border-slate-400 transition text-center tracking-[0.3em] font-mono text-base font-bold"
                        id="otp-input"
                        maxLength={6}
                        placeholder="------"
                        required
                        type="text"
                        value={otp}
                        onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                        disabled={isSubmitting}
                      />
                    </div>
                  </div>

                  {/* New Password */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[13px] font-semibold text-slate-700" htmlFor="new-pass">
                      {isEn ? "New Password" : "Mật khẩu mới"}
                    </label>
                    <div className="relative flex items-center">
                      <Lock className="w-4 h-4 absolute left-3.5 text-slate-400 pointer-events-none" />
                      <input
                        className="w-full h-11 pl-10 pr-10 bg-slate-50 border border-slate-200 text-slate-900 rounded-xl outline-none focus:bg-white focus:border-slate-400 transition text-sm font-medium"
                        id="new-pass"
                        placeholder={isEn ? "Minimum 8 characters..." : "Tối thiểu 8 ký tự..."}
                        required
                        type={showNewPass ? "text" : "password"}
                        value={newPass}
                        onChange={(e) => setNewPass(e.target.value)}
                        disabled={isSubmitting}
                      />
                      <button
                        type="button"
                        className="absolute right-3 text-slate-400 hover:text-slate-700 cursor-pointer bg-transparent border-0 p-1"
                        onClick={() => setShowNewPass(!showNewPass)}
                      >
                        {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Password Strength Checklist */}
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 flex flex-col gap-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 font-medium">
                        {isEn ? "Password strength:" : "Độ mạnh mật khẩu:"}
                      </span>
                      <span className={`font-bold ${passedCriteria === 5 ? "text-emerald-600" : passedCriteria >= 3 ? "text-amber-600" : "text-slate-600"}`}>
                        {getStrengthLabel()}
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5 h-1.5 w-full">
                      <div className={`h-full rounded-sm transition-all duration-300 ${passedCriteria >= 1 ? "bg-amber-500" : "bg-slate-200"}`}></div>
                      <div className={`h-full rounded-sm transition-all duration-300 ${passedCriteria >= 2 ? "bg-amber-500" : "bg-slate-200"}`}></div>
                      <div className={`h-full rounded-sm transition-all duration-300 ${passedCriteria >= 3 ? "bg-amber-500" : "bg-slate-200"}`}></div>
                      <div className={`h-full rounded-sm transition-all duration-300 ${passedCriteria >= 4 ? "bg-sky-500" : "bg-slate-200"}`}></div>
                      <div className={`h-full rounded-sm transition-all duration-300 ${passedCriteria >= 5 ? "bg-emerald-500" : "bg-slate-200"}`}></div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs pt-0.5">
                      <div className={`flex items-center gap-1.5 ${hasMinLength ? "text-emerald-700 font-semibold" : "text-slate-500"}`}>
                        {hasMinLength ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <XCircle className="w-3.5 h-3.5 text-slate-400" />}
                        <span>{isEn ? "At least 8 characters" : "Tối thiểu 8 ký tự"}</span>
                      </div>
                      <div className={`flex items-center gap-1.5 ${hasLowercase ? "text-emerald-700 font-semibold" : "text-slate-500"}`}>
                        {hasLowercase ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <XCircle className="w-3.5 h-3.5 text-slate-400" />}
                        <span>{isEn ? "At least 1 lowercase (a-z)" : "Ít nhất 1 chữ thường (a-z)"}</span>
                      </div>
                      <div className={`flex items-center gap-1.5 ${hasUppercase ? "text-emerald-700 font-semibold" : "text-slate-500"}`}>
                        {hasUppercase ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <XCircle className="w-3.5 h-3.5 text-slate-400" />}
                        <span>{isEn ? "At least 1 uppercase (A-Z)" : "Ít nhất 1 chữ hoa (A-Z)"}</span>
                      </div>
                      <div className={`flex items-center gap-1.5 ${hasNumber ? "text-emerald-700 font-semibold" : "text-slate-500"}`}>
                        {hasNumber ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <XCircle className="w-3.5 h-3.5 text-slate-400" />}
                        <span>{isEn ? "At least 1 number (0-9)" : "Ít nhất 1 chữ số (0-9)"}</span>
                      </div>
                      <div className={`flex items-center gap-1.5 ${hasSpecial ? "text-emerald-700 font-semibold" : "text-slate-500"}`}>
                        {hasSpecial ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <XCircle className="w-3.5 h-3.5 text-slate-400" />}
                        <span>{isEn ? "Special character (@$!%*?&)" : "Ký tự đặc biệt (@$!%*?&)"}</span>
                      </div>
                    </div>
                  </div>

                  {/* Confirm Password */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[13px] font-semibold text-slate-700" htmlFor="confirm-pass">
                      {isEn ? "Confirm new password" : "Xác nhận mật khẩu mới"}
                    </label>
                    <div className="relative flex items-center">
                      <Lock className="w-4 h-4 absolute left-3.5 text-slate-400 pointer-events-none" />
                      <input
                        className="w-full h-11 pl-10 pr-10 bg-slate-50 border border-slate-200 text-slate-900 rounded-xl outline-none focus:bg-white focus:border-slate-400 transition text-sm font-medium"
                        id="confirm-pass"
                        placeholder={isEn ? "Re-enter new password..." : "Nhập lại mật khẩu mới..."}
                        required
                        type={showConfirmPass ? "text" : "password"}
                        value={confirmPass}
                        onChange={(e) => setConfirmPass(e.target.value)}
                        disabled={isSubmitting}
                      />
                      <button
                        type="button"
                        className="absolute right-3 text-slate-400 hover:text-slate-700 cursor-pointer bg-transparent border-0 p-1"
                        onClick={() => setShowConfirmPass(!showConfirmPass)}
                      >
                        {showConfirmPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    className="w-full h-11 mt-1 rounded-xl bg-[#0369a1] hover:bg-[#075985] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-xs cursor-pointer disabled:bg-slate-100 disabled:text-slate-400 disabled:border disabled:border-slate-200/60 disabled:shadow-none disabled:cursor-not-allowed"
                    type="submit"
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{isEn ? "Verifying..." : "Đang xác thực..."}</span>
                      </>
                    ) : (
                      <>
                        <span>{isEn ? "Update Password" : "Cập nhật mật khẩu"}</span>
                        <CheckCircle2 className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              </div>
            )}

            {/* =========================================================================
                STEP 3: Success State
               ========================================================================= */}
            {step === 3 && (
              <div className="w-full bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 sm:p-8 text-center">
                <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-3.5 border border-emerald-200">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                </div>
                
                <span className="inline-block px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold uppercase mb-2 border border-emerald-200/60">
                  {isEn ? "Successfully Recovered" : "Khôi phục thành công"}
                </span>
                
                <h1 className="text-xl sm:text-[22px] font-bold text-slate-900 mb-2">
                  {isEn ? "Password Updated Successfully!" : "Mật khẩu đã được cập nhật!"}
                </h1>
                
                <p className="text-[13px] text-slate-600 max-w-md mx-auto mb-6 leading-relaxed">
                  {isEn
                    ? "Your account has been secured with your new password. All prior sessions on other devices have been automatically revoked."
                    : "Tài khoản của bạn đã được thiết lập mật khẩu mới an toàn. Toàn bộ phiên đăng nhập cũ trên các thiết bị khác đã được thu hồi tự động."}
                </p>

                <button
                  type="button"
                  className="w-full sm:w-auto px-6 h-11 rounded-xl bg-[#0369a1] hover:bg-[#075985] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-xs cursor-pointer"
                  onClick={() => navigate("/auth")}
                >
                  <LogIn className="w-4 h-4" />
                  <span>{isEn ? "Sign In Now" : "Đăng nhập ngay"}</span>
                </button>
              </div>
            )}

            {/* =========================================================================
                STEP 4: Token Locked (Brute-force lockout >= 5 attempts)
               ========================================================================= */}
            {step === 4 && (
              <div className="w-full bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 sm:p-8 text-center">
                <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-3.5 border border-rose-200">
                  <ShieldAlert className="w-6 h-6 text-rose-600" />
                </div>
                
                <span className="inline-block px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold uppercase mb-2 border border-rose-200/60">
                  {isEn ? "Verification Code Locked" : "Mã xác nhận đã bị khóa"}
                </span>
                
                <h1 className="text-xl sm:text-[22px] font-bold text-slate-900 mb-2">
                  {isEn ? "Maximum Attempts Exceeded" : "Đã quá số lần thử cho phép"}
                </h1>
                
                <p className="text-[13px] text-slate-600 max-w-md mx-auto mb-6 leading-relaxed">
                  {isEn
                    ? "To safeguard your maritime account data, this OTP token has been revoked after 5 failed attempts. Please submit a new request."
                    : "Để bảo đảm an toàn dữ liệu hàng hải của bạn, mã OTP này đã bị vô hiệu hóa vì nhập sai quá 5 lần. Vui lòng gửi lại yêu cầu để nhận mã mới."}
                </p>

                <button
                  type="button"
                  className="w-full sm:w-auto px-6 h-11 rounded-xl bg-[#0369a1] hover:bg-[#075985] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-xs cursor-pointer"
                  onClick={() => { setStep(1); setErrorMsg(""); setOtp(""); setNewPass(""); setConfirmPass(""); }}
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{isEn ? "Submit New Request" : "Gửi lại yêu cầu mới"}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
