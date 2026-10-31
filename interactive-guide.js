/**
 * Interactive In-App User Guide & Onboarding Tour System
 * Inspired by Notion, Linear, Duolingo, Superhuman & Raycast
 */

(function () {
  'use strict';

  // Helper translation accessor with fallback
  function getI18nText(key, fallback) {
    if (typeof window.t === 'function') {
      const val = window.t(key);
      if (val && val !== key) return val;
    }
    return fallback;
  }

  // Tour step definitions
  const TOUR_STEPS = [
    {
      page: 'overview',
      targetSelector: '#workspace-dropdown-wrap',
      titleKey: 'guide.tour.step1Title',
      titleFallback: 'Không gian làm việc riêng biệt',
      descKey: 'guide.tour.step1Desc',
      descFallback: 'Tách biệt thói quen cho Công việc, Cá nhân hay Học tập. Bấm vào đây để chuyển đổi linh hoạt hoặc tạo thêm không gian mới.',
      placement: 'bottom'
    },
    {
      page: 'overview',
      targetSelector: '#date-dropdown-wrap',
      titleKey: 'guide.tour.step2Title',
      titleFallback: 'Mốc thời gian & Khung ngày',
      descKey: 'guide.tour.step2Desc',
      descFallback: 'Xem lại danh sách thói quen hôm nay, hôm qua hoặc toàn bộ tuần này với menu chọn mốc thời gian tương tác tiện lợi.',
      placement: 'bottom'
    },
    {
      page: 'overview',
      targetSelector: '.stats-grid',
      titleKey: 'guide.tour.step3Title',
      titleFallback: 'Bảng tiến độ & Chuỗi kỷ lục',
      descKey: 'guide.tour.step3Desc',
      descFallback: 'Theo dõi tỷ lệ hoàn thành hôm nay, chuỗi ngày kỷ lục cao nhất và biểu đồ tần suất 7 ngày trong tuần.',
      placement: 'bottom'
    },
    {
      page: 'overview',
      targetSelector: '.habits-section',
      titleKey: 'guide.tour.step4Title',
      titleFallback: 'Check-in, Micro-habit & Cứu chuỗi',
      descKey: 'guide.tour.step4Desc',
      descFallback: 'Tích vào ô vuông để hoàn thành thói quen. Khi bận rộn, hãy làm bản Micro 2-phút hoặc dùng nút Cứu chuỗi khi cần để bảo vệ mạch streak!',
      placement: 'top'
    },
    {
      page: 'insights',
      targetSelector: '#insights-range-wrap',
      titleKey: 'guide.tour.step5Title',
      titleFallback: 'Phân tích & Thói quen Keystone',
      descKey: 'guide.tour.step5Desc',
      descFallback: 'Khám phá Bản đồ kiên trì 365 ngày và tìm ra Thói quen Keystone (thói quen đòn bẩy kích hoạt thành công cho các thói quen khác).',
      placement: 'bottom'
    },
    {
      page: 'journal',
      targetSelector: '.journal-compose',
      titleKey: 'guide.tour.step6Title',
      titleFallback: 'Nhật ký cảm xúc & Phản chiếu',
      descKey: 'guide.tour.step6Desc',
      descFallback: 'Dành 1 phút ghi lại suy ngẫm cuối ngày với các gợi ý nhanh (3 điều biết ơn, chiến thắng nhỏ) và chấm điểm tâm trạng để cải thiện năng lượng.',
      placement: 'bottom'
    },
    {
      page: 'settings',
      targetSelector: '#settings-panel-appearance',
      titleKey: 'guide.tour.step7Title',
      titleFallback: 'Cá nhân hóa & Phím tắt nhanh',
      descKey: 'guide.tour.step7Desc',
      descFallback: 'Tùy chỉnh màu nhấn, chuyển sang giao diện Tối (Dark Mode), cài đặt giờ nhắc nhở thông minh và quản lý dữ liệu sao lưu của bạn.',
      placement: 'top'
    }
  ];

  class InteractiveGuideSystem {
    constructor() {
      this.currentStep = 0;
      this.isTourRunning = false;
      this.overlayEl = null;
      this.spotlightBoxEl = null;
      this.popoverCardEl = null;
      this.guideModalEl = null;
      this.welcomeBannerEl = null;

      this.init();
    }

    init() {
      // Wait for DOM
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.setup());
      } else {
        this.setup();
      }
    }

    setup() {
      this.injectModal();
      this.injectTourElements();
      this.injectWelcomeBanner();
      this.bindTriggers();
      this.bindKeyboardShortcuts();
      this.checkAutoWelcome();
    }

    /* ----------------------------------------------------------------------
       1. GUIDE CENTER MODAL INJECTION & LOGIC
       ---------------------------------------------------------------------- */
    injectModal() {
      if (document.getElementById('interactive-guide-modal')) return;

      const modalHtml = `
        <dialog id="interactive-guide-modal" class="guide-dialog" aria-labelledby="guide-title">
          <div class="guide-dialog-content">
            <header class="guide-header">
              <div class="guide-header-top">
                <div class="guide-eyebrow-chip">
                  <span class="chip-sparkle">✦</span>
                  <span data-i18n="guide.eyebrow">TRUNG TÂM HƯỚNG DẪN</span>
                </div>
                <button type="button" class="guide-close-btn" id="guide-modal-close" aria-label="Đóng hướng dẫn">✕</button>
              </div>
              <h2 id="guide-title" data-i18n="guide.title">Làm chủ Habitual dễ dàng</h2>
              <p data-i18n="guide.subtitle">Khám phá phương pháp xây dựng thói quen khoa học, mẹo duy trì streak và phím tắt thao tác nhanh.</p>
            </header>

            <div class="guide-hero-tour-card">
              <div class="guide-hero-tour-info">
                <div class="guide-hero-tour-icon">🚀</div>
                <div class="guide-hero-tour-text">
                  <strong data-i18n="guide.heroTitle">Chuyến tham quan trực tiếp (1 phút)</strong>
                  <small data-i18n="guide.heroDesc">Dẫn dắt trực quan từng vị trí trên giao diện thực tế của Habitual.</small>
                </div>
              </div>
              <button type="button" class="guide-hero-tour-btn" id="start-tour-from-modal">
                <span data-i18n="guide.startTour">Bắt đầu Tour →</span>
              </button>
            </div>

            <nav class="guide-tabs" role="tablist">
              <button type="button" class="guide-tab-btn active" data-guide-tab="features" role="tab">
                <span>✨</span> <span data-i18n="guide.tabFeatures">Tính năng nổi bật</span>
              </button>
              <button type="button" class="guide-tab-btn" data-guide-tab="shortcuts" role="tab">
                <span>⌨️</span> <span data-i18n="guide.tabShortcuts">Phím tắt nhanh</span>
              </button>
              <button type="button" class="guide-tab-btn" data-guide-tab="science" role="tab">
                <span>🧠</span> <span data-i18n="guide.tabScience">Khoa học thói quen</span>
              </button>
              <button type="button" class="guide-tab-btn" data-guide-tab="faq" role="tab">
                <span>💬</span> <span data-i18n="guide.tabFaq">Hỏi đáp thường gặp</span>
              </button>
            </nav>

            <div class="guide-body">
              <!-- Panel 1: Features -->
              <section class="guide-panel active" id="guide-panel-features" role="tabpanel">
                <div class="guide-features-grid">
                  <div class="guide-feature-card">
                    <div class="guide-feature-head">
                      <div class="guide-feature-icon">🛡️</div>
                      <strong data-i18n="guide.featRescue">Cứu chuỗi & Phòng cấp cứu 48h</strong>
                    </div>
                    <p data-i18n="guide.featRescueDesc">Lỡ quên check-in? Bạn có 48 giờ để kích hoạt Khiên bảo hiểm hoặc làm thử thách bù đắp mà không mất mạch streak kỷ lục.</p>
                    <span class="guide-feature-tag" data-i18n="guide.tagExclusive">Đặc quyền Habitual</span>
                  </div>

                  <div class="guide-feature-card">
                    <div class="guide-feature-head">
                      <div class="guide-feature-icon">⚡</div>
                      <strong data-i18n="guide.featMicro">Thói quen Micro 2-phút</strong>
                    </div>
                    <p data-i18n="guide.featMicroDesc">Những ngày mệt mỏi, hãy chuyển sang phiên bản 2 phút (đọc 1 trang sách, 5 cái chống đẩy) để duy trì quán tính hành vi.</p>
                    <span class="guide-feature-tag" data-i18n="guide.tagFlexibility">Độ đàn hồi cao</span>
                  </div>

                  <div class="guide-feature-card">
                    <div class="guide-feature-head">
                      <div class="guide-feature-icon">🔗</div>
                      <strong data-i18n="guide.featStack">Chuỗi Routine Stacks</strong>
                    </div>
                    <p data-i18n="guide.featStackDesc">Ghép thói quen mới ngay sau một thói quen có sẵn. Lưu và kích hoạt quy trình buổi sáng hoặc tối chỉ bằng một cú nhấp.</p>
                    <span class="guide-feature-tag" data-i18n="guide.tagEfficiency">Hiệu suất x3</span>
                  </div>

                  <div class="guide-feature-card">
                    <div class="guide-feature-head">
                      <div class="guide-feature-icon">👑</div>
                      <strong data-i18n="guide.featKeystone">Thói quen Keystone</strong>
                    </div>
                    <p data-i18n="guide.featKeystoneDesc">Hệ thống phân tích tương quan chỉ ra thói quen cốt lõi nào khi hoàn thành sẽ kéo theo tỷ lệ hoàn thành cao nhất cho các mục khác.</p>
                    <span class="guide-feature-tag" data-i18n="guide.tagSmartInsights">Phân tích AI</span>
                  </div>
                </div>
              </section>

              <!-- Panel 2: Shortcuts -->
              <section class="guide-panel" id="guide-panel-shortcuts" role="tabpanel">
                <table class="guide-shortcuts-table">
                  <tbody>
                    <tr>
                      <td><div class="guide-kbd-combo"><kbd class="guide-kbd">1</kbd> - <kbd class="guide-kbd">5</kbd></div></td>
                      <td data-i18n="guide.scNumbers">Chuyển nhanh qua Tổng quan, Thói quen, Phân tích, Nhật ký, Cài đặt</td>
                    </tr>
                    <tr>
                      <td><div class="guide-kbd-combo"><kbd class="guide-kbd">Ctrl</kbd> + <kbd class="guide-kbd">B</kbd></div></td>
                      <td data-i18n="guide.scSidebar">Mở / Thu gọn thanh điều hướng bên</td>
                    </tr>
                    <tr>
                      <td><div class="guide-kbd-combo"><kbd class="guide-kbd">N</kbd></div></td>
                      <td data-i18n="guide.scNewHabit">Mở cửa sổ thêm thói quen mới</td>
                    </tr>
                    <tr>
                      <td><div class="guide-kbd-combo"><kbd class="guide-kbd">?</kbd></div></td>
                      <td data-i18n="guide.scHelp">Mở Trung tâm Hướng dẫn & Trợ giúp này</td>
                    </tr>
                    <tr>
                      <td><div class="guide-kbd-combo"><kbd class="guide-kbd">Esc</kbd></div></td>
                      <td data-i18n="guide.scEsc">Đóng hộp thoại, menu dropdown hoặc Tour đang mở</td>
                    </tr>
                  </tbody>
                </table>
              </section>

              <!-- Panel 3: Science -->
              <section class="guide-panel" id="guide-panel-science" role="tabpanel">
                <div class="guide-science-grid">
                  <div class="guide-science-item">
                    <div class="guide-science-num">1</div>
                    <div class="guide-science-info">
                      <strong data-i18n="guide.sciRule1">Làm cho rõ ràng (Make it Obvious)</strong>
                      <p data-i18n="guide.sciRule1Desc">Xác định thời gian và không gian cụ thể. Ví dụ: "Tôi sẽ thiền 5 phút tại bàn làm việc lúc 7:00 sáng".</p>
                    </div>
                  </div>
                  <div class="guide-science-item">
                    <div class="guide-science-num">2</div>
                    <div class="guide-science-info">
                      <strong data-i18n="guide.sciRule2">Làm cho hấp dẫn (Make it Attractive)</strong>
                      <p data-i18n="guide.sciRule2Desc">Kết hợp hành động bạn cần làm với điều bạn thích làm (Temptation Bundling) để não bộ hào hứng hơn.</p>
                    </div>
                  </div>
                  <div class="guide-science-item">
                    <div class="guide-science-num">3</div>
                    <div class="guide-science-info">
                      <strong data-i18n="guide.sciRule3">Làm cho dễ dàng (Make it Easy)</strong>
                      <p data-i18n="guide.sciRule3Desc">Giảm bớt lực cản ban đầu bằng Quy tắc 2 phút. Bắt đầu nhỏ đến mức bạn không thể từ chối.</p>
                    </div>
                  </div>
                  <div class="guide-science-item">
                    <div class="guide-science-num">4</div>
                    <div class="guide-science-info">
                      <strong data-i18n="guide.sciRule4">Làm cho thỏa mãn (Make it Satisfying)</strong>
                      <p data-i18n="guide.sciRule4Desc">Cảm giác tích vào ô vuông và nhìn streak tăng lên tạo dopamine tức thì củng cố thói quen lâu dài.</p>
                    </div>
                  </div>
                </div>
              </section>

              <!-- Panel 4: FAQ -->
              <section class="guide-panel" id="guide-panel-faq" role="tabpanel">
                <div class="guide-faq-grid">
                  <div class="guide-faq-item is-open">
                    <div class="guide-faq-q">
                      <span data-i18n="guide.faqQ1">Dữ liệu thói quen của tôi được lưu ở đâu?</span>
                      <span class="guide-faq-chevron">⌄</span>
                    </div>
                    <div class="guide-faq-a" data-i18n="guide.faqA1">Dữ liệu được lưu trữ an toàn trong trình duyệt (Offline First) và tự động đồng bộ hóa lên MongoDB khi bạn trực tuyến.</div>
                  </div>
                  <div class="guide-faq-item">
                    <div class="guide-faq-q">
                      <span data-i18n="guide.faqQ2">Làm thế nào để đổi sang giao diện Tối (Dark Mode)?</span>
                      <span class="guide-faq-chevron">⌄</span>
                    </div>
                    <div class="guide-faq-a" data-i18n="guide.faqA2">Bạn có thể nhấp vào menu 3 chấm ở góc ảnh hồ sơ bên dưới thanh bên, hoặc vào Cài đặt > Giao diện để chọn chủ đề Tối.</div>
                  </div>
                  <div class="guide-faq-item">
                    <div class="guide-faq-q">
                      <span data-i18n="guide.faqQ3">Tôi có thể xuất dữ liệu sang máy tính khác không?</span>
                      <span class="guide-faq-chevron">⌄</span>
                    </div>
                    <div class="guide-faq-a" data-i18n="guide.faqA3">Có! Vào Cài đặt > tab Dữ liệu của bạn > bấm 'Xuất JSON'. Khi sang thiết bị khác, bạn chỉ cần chọn 'Nhập bản sao lưu'.</div>
                  </div>
                </div>
              </section>
            </div>

            <footer class="guide-footer">
              <span id="guide-status-text" data-i18n="guide.footerHint">💡 Mẹo: Bấm phím '?' bất cứ lúc nào để mở hướng dẫn nhanh.</span>
              <button type="button" class="guide-footer-restart" id="reset-tour-btn">
                <span>↺</span> <span data-i18n="guide.resetTour">Đặt lại trạng thái tour</span>
              </button>
            </footer>
          </div>
        </dialog>
      `;

      document.body.insertAdjacentHTML('beforeend', modalHtml);
      this.guideModalEl = document.getElementById('interactive-guide-modal');
      this.bindModalEvents();
    }

    bindModalEvents() {
      if (!this.guideModalEl) return;

      // Close button
      document.getElementById('guide-modal-close')?.addEventListener('click', () => {
        this.closeModal();
      });

      // Close on backdrop click
      this.guideModalEl.addEventListener('click', (e) => {
        if (e.target === this.guideModalEl) {
          this.closeModal();
        }
      });

      // Tabs switching
      this.guideModalEl.querySelectorAll('.guide-tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tabId = btn.dataset.guideTab;
          this.guideModalEl.querySelectorAll('.guide-tab-btn').forEach((b) => b.classList.remove('active'));
          this.guideModalEl.querySelectorAll('.guide-panel').forEach((p) => p.classList.remove('active'));

          btn.classList.add('active');
          const panel = document.getElementById(`guide-panel-${tabId}`);
          if (panel) panel.classList.add('active');
        });
      });

      // FAQ accordion toggle
      this.guideModalEl.querySelectorAll('.guide-faq-q').forEach((q) => {
        q.addEventListener('click', () => {
          const item = q.closest('.guide-faq-item');
          item?.classList.toggle('is-open');
        });
      });

      // Start tour button
      document.getElementById('start-tour-from-modal')?.addEventListener('click', () => {
        this.closeModal();
        setTimeout(() => this.startTour(), 150);
      });

      // Reset tour state
      document.getElementById('reset-tour-btn')?.addEventListener('click', () => {
        try {
          localStorage.removeItem('habitual_guide_tour_completed');
          if (typeof window.showToast === 'function') {
            window.showToast(getI18nText('guide.tourResetToast', 'Đã đặt lại trạng thái. Bạn có thể tham gia Tour lại bất cứ lúc nào!'));
          }
        } catch (e) {}
      });
    }

    openModal() {
      if (this.guideModalEl && typeof this.guideModalEl.showModal === 'function') {
        this.guideModalEl.showModal();
      }
    }

    closeModal() {
      if (this.guideModalEl && this.guideModalEl.open) {
        this.guideModalEl.close();
      }
    }

    /* ----------------------------------------------------------------------
       2. INTERACTIVE SPOTLIGHT TOUR INJECTION & ENGINE
       ---------------------------------------------------------------------- */
    injectTourElements() {
      if (document.getElementById('tour-spotlight-overlay')) return;

      const tourHtml = `
        <div class="tour-overlay" id="tour-spotlight-overlay" hidden>
          <div class="tour-spotlight-box" id="tour-spotlight-box"></div>
          <div class="tour-popover-card" id="tour-popover-card" role="dialog" aria-live="polite">
            <div class="tour-card-header">
              <span class="tour-step-chip" id="tour-step-chip">Bước 1 / 7</span>
              <button type="button" class="tour-card-close" id="tour-close-btn" aria-label="Đóng tour">✕</button>
            </div>
            <h3 class="tour-card-title" id="tour-card-title">Tiêu đề bước</h3>
            <div class="tour-card-body" id="tour-card-body">Mô tả chi tiết vị trí tính năng.</div>
            <div class="tour-card-footer">
              <div class="tour-progress-dots" id="tour-progress-dots"></div>
              <div class="tour-actions-group">
                <button type="button" class="tour-btn-skip" id="tour-btn-skip">Bỏ qua</button>
                <button type="button" class="tour-btn-prev" id="tour-btn-prev">← Quay lại</button>
                <button type="button" class="tour-btn-next" id="tour-btn-next">
                  <span id="tour-btn-next-text">Tiếp tục</span> <span class="arrow-icon">→</span>
                </button>
              </div>
            </div>
          </div>
        </div>
        <canvas id="tour-confetti-canvas" hidden></canvas>
      `;

      document.body.insertAdjacentHTML('beforeend', tourHtml);
      this.overlayEl = document.getElementById('tour-spotlight-overlay');
      this.spotlightBoxEl = document.getElementById('tour-spotlight-box');
      this.popoverCardEl = document.getElementById('tour-popover-card');

      this.bindTourEvents();
    }

    bindTourEvents() {
      document.getElementById('tour-close-btn')?.addEventListener('click', () => this.endTour());
      document.getElementById('tour-btn-skip')?.addEventListener('click', () => this.endTour());
      document.getElementById('tour-btn-prev')?.addEventListener('click', () => this.prevStep());
      document.getElementById('tour-btn-next')?.addEventListener('click', () => this.nextStep());

      // Reposition on window resize / scroll while tour is active
      window.addEventListener('resize', () => {
        if (this.isTourRunning) this.renderCurrentStep();
      });
    }

    startTour(startFromStep = 0) {
      this.isTourRunning = true;
      this.currentStep = startFromStep;
      if (this.overlayEl) this.overlayEl.hidden = false;
      document.body.classList.add('tour-in-progress');

      this.renderCurrentStep();
    }

    endTour(completed = false) {
      this.isTourRunning = false;
      if (this.overlayEl) this.overlayEl.hidden = true;
      document.body.classList.remove('tour-in-progress');

      if (completed) {
        try {
          localStorage.setItem('habitual_guide_tour_completed', 'true');
        } catch (e) {}

        this.fireConfetti();
        if (typeof window.showToast === 'function') {
          window.showToast(getI18nText('guide.tourCompletedToast', '🎉 Chúc mừng bạn đã hoàn thành Tour! Chúc bạn xây dựng thói quen vững vàng.'));
        }
      }

      // Return to overview page cleanly
      this.navigateToPage('overview');
    }

    nextStep() {
      if (this.currentStep < TOUR_STEPS.length - 1) {
        this.currentStep++;
        this.renderCurrentStep();
      } else {
        this.endTour(true);
      }
    }

    prevStep() {
      if (this.currentStep > 0) {
        this.currentStep--;
        this.renderCurrentStep();
      }
    }

    navigateToPage(page) {
      if (!page) return;
      // Trigger native nav link click if available
      const navItem = document.querySelector(`.nav-item[data-page="${page}"]`);
      if (navItem) {
        navItem.click();
      } else {
        // Fallback page switcher
        document.querySelectorAll('.page-view').forEach((pv) => {
          pv.classList.toggle('active', pv.dataset.view === page);
        });
      }
    }

    renderCurrentStep() {
      if (!this.isTourRunning) return;

      const step = TOUR_STEPS[this.currentStep];
      if (!step) return;

      // 1. Ensure correct page is active
      this.navigateToPage(step.page);

      // Give DOM brief tick to switch view layout
      setTimeout(() => {
        let targetEl = document.querySelector(step.targetSelector);
        if (!targetEl) {
          // If specific element not found, fallback to header cover of that page
          targetEl = document.querySelector(`.page-view[data-view="${step.page}"] .hero-cover-card`) || document.body;
        }

        // Scroll into view smoothly if needed
        try {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (e) {}

        setTimeout(() => {
          this.positionSpotlightAndCard(targetEl, step);
          this.updateCardContent(step);
        }, 120);
      }, 80);
    }

    positionSpotlightAndCard(targetEl, step) {
      if (!this.spotlightBoxEl || !this.popoverCardEl) return;

      const rect = targetEl.getBoundingClientRect();
      const padding = 8;

      // Spotlight Box position
      const boxTop = Math.max(0, rect.top - padding);
      const boxLeft = Math.max(0, rect.left - padding);
      const boxWidth = rect.width + padding * 2;
      const boxHeight = rect.height + padding * 2;

      this.spotlightBoxEl.style.top = `${boxTop}px`;
      this.spotlightBoxEl.style.left = `${boxLeft}px`;
      this.spotlightBoxEl.style.width = `${boxWidth}px`;
      this.spotlightBoxEl.style.height = `${boxHeight}px`;

      // Popover Card position calculation
      const cardRect = this.popoverCardEl.getBoundingClientRect();
      const cardWidth = cardRect.width || 380;
      const cardHeight = cardRect.height || 220;
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;

      let cardTop = 0;
      let cardLeft = 0;

      if (step.placement === 'top') {
        cardTop = boxTop - cardHeight - 14;
        if (cardTop < 16) {
          // Flip to bottom if clipping top
          cardTop = boxTop + boxHeight + 14;
        }
      } else {
        // Default bottom
        cardTop = boxTop + boxHeight + 14;
        if (cardTop + cardHeight > viewportHeight - 16) {
          // Flip to top if clipping bottom
          cardTop = Math.max(16, boxTop - cardHeight - 14);
        }
      }

      // Center horizontally relative to target
      cardLeft = boxLeft + (boxWidth / 2) - (cardWidth / 2);
      // Keep within viewport horizontal bounds
      if (cardLeft < 16) cardLeft = 16;
      if (cardLeft + cardWidth > viewportWidth - 16) {
        cardLeft = viewportWidth - cardWidth - 16;
      }

      this.popoverCardEl.style.top = `${cardTop}px`;
      this.popoverCardEl.style.left = `${cardLeft}px`;
    }

    updateCardContent(step) {
      const stepIndex = this.currentStep + 1;
      const totalSteps = TOUR_STEPS.length;

      // Update Step Chip
      const chipEl = document.getElementById('tour-step-chip');
      if (chipEl) {
        chipEl.textContent = `${getI18nText('guide.tour.step', 'Bước')} ${stepIndex} / ${totalSteps}`;
      }

      // Update Title & Body
      const titleEl = document.getElementById('tour-card-title');
      if (titleEl) {
        titleEl.textContent = getI18nText(step.titleKey, step.titleFallback);
      }

      const bodyEl = document.getElementById('tour-card-body');
      if (bodyEl) {
        bodyEl.textContent = getI18nText(step.descKey, step.descFallback);
      }

      // Update Prev Button visibility
      const prevBtn = document.getElementById('tour-btn-prev');
      if (prevBtn) {
        prevBtn.hidden = this.currentStep === 0;
        prevBtn.textContent = `← ${getI18nText('guide.tour.back', 'Quay lại')}`;
      }

      // Update Next Button text
      const nextBtnText = document.getElementById('tour-btn-next-text');
      if (nextBtnText) {
        if (this.currentStep === totalSteps - 1) {
          nextBtnText.textContent = getI18nText('guide.tour.finish', 'Hoàn tất 🎉');
        } else {
          nextBtnText.textContent = getI18nText('guide.tour.next', 'Tiếp tục');
        }
      }

      // Update Progress Dots
      const dotsContainer = document.getElementById('tour-progress-dots');
      if (dotsContainer) {
        dotsContainer.innerHTML = '';
        for (let i = 0; i < totalSteps; i++) {
          const dot = document.createElement('span');
          dot.className = `tour-dot ${i === this.currentStep ? 'active' : ''}`;
          dot.addEventListener('click', () => {
            this.currentStep = i;
            this.renderCurrentStep();
          });
          dotsContainer.appendChild(dot);
        }
      }
    }

    /* ----------------------------------------------------------------------
       3. CELEBRATION CONFETTI EFFECT
       ---------------------------------------------------------------------- */
    fireConfetti() {
      const canvas = document.getElementById('tour-confetti-canvas');
      if (!canvas) return;

      canvas.hidden = false;
      const ctx = canvas.getContext('2d');
      const width = (canvas.width = window.innerWidth);
      const height = (canvas.height = window.innerHeight);

      const colors = ['#d8f087', '#526c56', '#6366f1', '#f59e0b', '#ec4899', '#3b82f6'];
      const particles = [];
      const particleCount = 60;

      for (let i = 0; i < particleCount; i++) {
        particles.push({
          x: width / 2,
          y: height / 2 + 50,
          vx: (Math.random() - 0.5) * 16,
          vy: (Math.random() - 0.7) * 18,
          size: Math.random() * 8 + 4,
          color: colors[Math.floor(Math.random() * colors.length)],
          rotation: Math.random() * 360,
          rotSpeed: (Math.random() - 0.5) * 12,
          opacity: 1
        });
      }

      let animationFrame;
      const render = () => {
        ctx.clearRect(0, 0, width, height);
        let active = 0;

        for (const p of particles) {
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.45; // gravity
          p.rotation += p.rotSpeed;
          p.opacity -= 0.015;

          if (p.opacity > 0) {
            active++;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate((p.rotation * Math.PI) / 180);
            ctx.fillStyle = p.color;
            ctx.globalAlpha = Math.max(0, p.opacity);
            ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
            ctx.restore();
          }
        }

        if (active > 0) {
          animationFrame = requestAnimationFrame(render);
        } else {
          ctx.clearRect(0, 0, width, height);
          canvas.hidden = true;
          cancelAnimationFrame(animationFrame);
        }
      };

      render();
    }

    /* ----------------------------------------------------------------------
       4. WELCOME BANNER FOR NEW USERS
       ---------------------------------------------------------------------- */
    injectWelcomeBanner() {
      if (document.getElementById('tour-welcome-banner')) return;

      const bannerHtml = `
        <div class="tour-welcome-banner" id="tour-welcome-banner" hidden>
          <div class="welcome-banner-top">
            <div class="welcome-banner-icon">✨</div>
            <div class="welcome-banner-text">
              <strong data-i18n="guide.welcomeTitle">Chào mừng bạn đến với Habitual!</strong>
              <p data-i18n="guide.welcomeDesc">Khám phá nhanh 1 phút cách duy trì thói quen và bảo vệ streak dễ dàng.</p>
            </div>
            <button type="button" class="welcome-banner-close" id="welcome-banner-close" aria-label="Đóng">✕</button>
          </div>
          <div class="welcome-banner-actions">
            <button type="button" class="welcome-banner-dismiss" id="welcome-banner-dismiss" data-i18n="guide.welcomeLater">Để sau</button>
            <button type="button" class="welcome-banner-start" id="welcome-banner-start" data-i18n="guide.welcomeStart">Khám phá ngay →</button>
          </div>
        </div>
      `;

      document.body.insertAdjacentHTML('beforeend', bannerHtml);
      this.welcomeBannerEl = document.getElementById('tour-welcome-banner');

      document.getElementById('welcome-banner-close')?.addEventListener('click', () => {
        this.dismissWelcomeBanner();
      });

      document.getElementById('welcome-banner-dismiss')?.addEventListener('click', () => {
        this.dismissWelcomeBanner();
      });

      document.getElementById('welcome-banner-start')?.addEventListener('click', () => {
        this.dismissWelcomeBanner();
        this.startTour();
      });
    }

    checkAutoWelcome() {
      try {
        const completed = localStorage.getItem('habitual_guide_tour_completed');
        const dismissedSession = sessionStorage.getItem('habitual_welcome_dismissed');
        if (!completed && !dismissedSession && this.welcomeBannerEl) {
          // Delay display 2 seconds for pleasant entrance
          setTimeout(() => {
            if (!this.isTourRunning && this.welcomeBannerEl) {
              this.welcomeBannerEl.hidden = false;
            }
          }, 2000);
        }
      } catch (e) {}
    }

    dismissWelcomeBanner() {
      if (this.welcomeBannerEl) {
        this.welcomeBannerEl.hidden = true;
      }
      try {
        sessionStorage.setItem('habitual_welcome_dismissed', 'true');
      } catch (e) {}
    }

    /* ----------------------------------------------------------------------
       5. TRIGGERS & KEYBOARD BINDINGS
       ---------------------------------------------------------------------- */
    bindTriggers() {
      // Topbar Help button
      document.getElementById('help-guide-btn')?.addEventListener('click', () => {
        this.openModal();
      });

      // Profile menu item
      document.getElementById('profile-help-guide')?.addEventListener('click', () => {
        // Close profile popover if open
        const popover = document.getElementById('profile-popover');
        if (popover) popover.hidden = true;
        this.openModal();
      });
    }

    bindKeyboardShortcuts() {
      document.addEventListener('keydown', (e) => {
        // Do not trigger if typing inside input / textarea
        const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
        const isEditing = activeTag === 'input' || activeTag === 'textarea' || document.activeElement?.isContentEditable;

        // Press '?' to toggle Guide Center
        if (e.key === '?' && !isEditing && !this.isTourRunning) {
          e.preventDefault();
          if (this.guideModalEl && this.guideModalEl.open) {
            this.closeModal();
          } else {
            this.openModal();
          }
          return;
        }

        // Tour keyboard navigation
        if (this.isTourRunning) {
          if (e.key === 'ArrowRight' || e.key === 'Enter') {
            e.preventDefault();
            this.nextStep();
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            this.prevStep();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            this.endTour();
          }
        }
      });
    }
  }

  // Expose instance on window
  window.interactiveGuide = new InteractiveGuideSystem();
})();
