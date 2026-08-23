/**
 * ============================================
 * SAARTHI Admin Dashboard — Login Page Logic
 * ============================================
 * 
 * Handles OTP flow, role selection, form validation,
 * and UI interactions. Firebase auth will be integrated later.
 */

(function () {
  'use strict';

  // ===== DOM References =====
  const phoneInput      = document.getElementById('phone-input');
  const sendOtpBtn      = document.getElementById('send-otp-btn');
  const otpSection      = document.getElementById('otp-section');
  const otpPhoneDisplay = document.getElementById('otp-phone-display');
  const otpBoxes        = document.querySelectorAll('.otp-box');
  const resendOtpBtn    = document.getElementById('resend-otp-btn');
  const resendTimer     = document.getElementById('resend-timer');
  const roleCards       = document.querySelectorAll('.role-card');
  const verifyBtn       = document.getElementById('verify-login-btn');
  const loginForm       = document.getElementById('login-form');

  // ===== State =====
  let selectedRole = null;
  let otpSent = false;
  let resendCountdown = null;
  let timerSeconds = 30;

  // ===== Phone Input Formatting =====
  phoneInput.addEventListener('input', (e) => {
    // Strip non-digits, format with space after 5th digit
    let raw = e.target.value.replace(/\D/g, '');
    if (raw.length > 10) raw = raw.slice(0, 10);
    if (raw.length > 5) {
      e.target.value = raw.slice(0, 5) + ' ' + raw.slice(5);
    } else {
      e.target.value = raw;
    }
  });

  phoneInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      sendOtpBtn.click();
    }
  });

  // ===== Send OTP =====
  sendOtpBtn.addEventListener('click', async () => {
    const phone = phoneInput.value.replace(/\s/g, '');
    
    if (phone.length !== 10) {
      showToast('Please enter a valid 10-digit mobile number', 'error');
      phoneInput.focus();
      phoneInput.parentElement.style.animation = 'shake 0.4s ease';
      setTimeout(() => phoneInput.parentElement.style.animation = '', 400);
      return;
    }

    // Format display
    const formatted = `+91 ${phone.slice(0, 5)} ${phone.slice(5)}`;
    otpPhoneDisplay.textContent = formatted;

    // Button loading state
    sendOtpBtn.classList.add('btn-loading');
    sendOtpBtn.disabled = true;

    // Simulate OTP sending (Firebase integration later)
    await simulateDelay(1200);

    sendOtpBtn.classList.remove('btn-loading');
    sendOtpBtn.disabled = false;
    otpSent = true;

    showToast('OTP sent successfully!', 'success');

    // Focus first OTP box
    otpBoxes[0].focus();

    // Start resend timer
    startResendTimer();
  });

  // ===== OTP Input Handling =====
  otpBoxes.forEach((box, index) => {
    box.addEventListener('input', (e) => {
      const val = e.target.value.replace(/\D/g, '');
      e.target.value = val.slice(0, 1);

      if (val && index < otpBoxes.length - 1) {
        otpBoxes[index + 1].focus();
      }

      // Add filled class
      if (val) {
        box.classList.add('filled');
      } else {
        box.classList.remove('filled');
      }
    });

    box.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !box.value && index > 0) {
        otpBoxes[index - 1].focus();
        otpBoxes[index - 1].value = '';
        otpBoxes[index - 1].classList.remove('filled');
      }
      
      if (e.key === 'ArrowLeft' && index > 0) {
        e.preventDefault();
        otpBoxes[index - 1].focus();
      }
      
      if (e.key === 'ArrowRight' && index < otpBoxes.length - 1) {
        e.preventDefault();
        otpBoxes[index + 1].focus();
      }
    });

    // Handle paste
    box.addEventListener('paste', (e) => {
      e.preventDefault();
      const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
      pasted.split('').forEach((digit, i) => {
        if (otpBoxes[index + i]) {
          otpBoxes[index + i].value = digit;
          otpBoxes[index + i].classList.add('filled');
        }
      });
      // Focus the next empty box or the last one
      const nextEmpty = Array.from(otpBoxes).findIndex(b => !b.value);
      if (nextEmpty !== -1) {
        otpBoxes[nextEmpty].focus();
      } else {
        otpBoxes[otpBoxes.length - 1].focus();
      }
    });
  });

  // ===== Resend Timer =====
  function startResendTimer() {
    timerSeconds = 30;
    resendOtpBtn.disabled = true;
    updateTimerDisplay();

    resendCountdown = setInterval(() => {
      timerSeconds--;
      updateTimerDisplay();

      if (timerSeconds <= 0) {
        clearInterval(resendCountdown);
        resendOtpBtn.disabled = false;
        resendOtpBtn.innerHTML = 'Resend OTP';
      }
    }, 1000);
  }

  function updateTimerDisplay() {
    resendTimer.textContent = timerSeconds;
    resendOtpBtn.innerHTML = `Resend in <span id="resend-timer">${timerSeconds}</span>s`;
  }

  // Resend button click
  resendOtpBtn.addEventListener('click', () => {
    if (!resendOtpBtn.disabled) {
      // Clear OTP fields
      otpBoxes.forEach(box => {
        box.value = '';
        box.classList.remove('filled');
      });
      otpBoxes[0].focus();
      showToast('OTP resent!', 'success');
      startResendTimer();
    }
  });

  // ===== Role Selection =====
  roleCards.forEach(card => {
    card.addEventListener('click', () => {
      // Deselect all
      roleCards.forEach(c => c.classList.remove('selected'));
      // Select this one
      card.classList.add('selected');
      selectedRole = card.dataset.role;
      
      // Subtle pulse animation
      card.style.animation = 'pulse 0.3s ease';
      setTimeout(() => card.style.animation = '', 300);
    });
  });

  // ===== Form Submission =====
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    // Validation
    const phone = phoneInput.value.replace(/\s/g, '');
    if (phone.length !== 10) {
      showToast('Please enter a valid mobile number', 'error');
      return;
    }

    const otp = Array.from(otpBoxes).map(b => b.value).join('');
    if (otp.length !== 6) {
      showToast('Please enter the complete 6-digit OTP', 'error');
      // Shake the OTP section
      document.querySelector('.otp-inputs').style.animation = 'shake 0.4s ease';
      setTimeout(() => document.querySelector('.otp-inputs').style.animation = '', 400);
      return;
    }

    if (!selectedRole) {
      showToast('Please select your role', 'error');
      // Highlight role section
      document.querySelector('.role-grid').style.animation = 'shake 0.4s ease';
      setTimeout(() => document.querySelector('.role-grid').style.animation = '', 400);
      return;
    }

    // Loading state
    verifyBtn.classList.add('btn-loading');
    verifyBtn.disabled = true;

    // Simulate verification (Firebase auth later)
    await simulateDelay(1500);

    verifyBtn.classList.remove('btn-loading');
    verifyBtn.disabled = false;

    showToast(`Login successful! Redirecting to Control Room...`, 'success');

    // Save role in session
    localStorage.setItem('saarthi_user_role', selectedRole);

    setTimeout(() => {
      window.location.href = 'dashboard.html';
    }, 1000);
  });

  // ===== Utility Functions =====
  function simulateDelay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function formatRole(role) {
    const roleMap = {
      'iccc_operator': 'ICCC Operator',
      'hospital': 'Hospital',
      'towing': 'Towing Service'
    };
    return roleMap[role] || role;
  }

  // Toast notification system
  function showToast(message, type = 'info') {
    // Remove existing toast
    const existing = document.querySelector('.toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);

    // Trigger animation
    requestAnimationFrame(() => {
      toast.classList.add('show');
    });

    // Auto dismiss
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 400);
    }, 3000);
  }

  // ===== Keyboard accessibility =====
  document.addEventListener('keydown', (e) => {
    // Escape to clear selections
    if (e.key === 'Escape') {
      roleCards.forEach(c => c.classList.remove('selected'));
      selectedRole = null;
    }
  });

})();
