import { FC, useState, useEffect, useRef, DragEvent, PointerEvent } from "react";
import { useLocation, useNavigate, useOutletContext, Navigate } from "react-router";
import styles from "./PickMyOwn.module.scss";
import backImg from "/src/assets/cardBack.png";
import { useTarotCards } from "../../hooks/useTarotCards";
import { imageUrlByIndex } from "../../utils/cardAssets";
import * as CONSTS from "../../utils/pickMyOwnPage";
import { createDraw } from "../../services";
import { LocationState } from "../../types/locationStates";
import { type CSSVars } from "../../types/pickMyOwnPage";
import { ROUTES } from "../../routes";
import { ProtectedLayoutContext } from "../../layouts/ProtectedLayout/ProtectedLayout";
import { usePickMyOwnGeometry } from "../../hooks/usePickMyOwnGeometry";
import { usePickMyOwnPhases } from "../../hooks/usePickMyOwnPhases";
import GotoIcon from "../../assets/gotoIcon.svg?react";
import { useChatGptPrompt } from "../../hooks/useChatGptPrompt";
import { useIsMobile } from "../../hooks/useIsMobile";

const labels = ["past", "now", "future"] as const;

const PickMyOwn: FC = () => {
  const { data: cards, error, isPending } = useTarotCards();
  const location = useLocation();
  const { state } = location as { state: LocationState | null };
  const isDemo = location.pathname.startsWith(ROUTES.demo);
  const question = state?.question ?? "";
  const navigate = useNavigate();
  const { setShowReadingTopBar } = useOutletContext<ProtectedLayoutContext>();
  const geo = usePickMyOwnGeometry();
  const isMobile = useIsMobile();
  const [focusedCard, setFocusedCard] = useState<number | null>(
    isMobile ? CONSTS.MOBILE_DEFAULT_CARD : null,
  );
  const mobileTrackRef = useRef<HTMLDivElement | null>(null);
  const mobileDragPointerRef = useRef<number | null>(null);
  const [isMobileControlDragging, setIsMobileControlDragging] = useState(false);
  const [hasPlayedSliderHint, setHasPlayedSliderHint] = useState(false);

  /** Percentage used to position the controller. */
  const mobileCardIndex = focusedCard ?? CONSTS.MOBILE_DEFAULT_CARD;
  const mobileControlPercent = CONSTS.COUNT > 1 ? (mobileCardIndex / (CONSTS.COUNT - 1)) * 100 : 50;

  const [flipped, setFlipped] = useState<Set<number>>(new Set());

  /** Drag & drop slots (exactly 3) */
  const [slots, setSlots] = useState<(number | null)[]>([null, null, null]);
  const [overSlot, setOverSlot] = useState<number | null>(null);
  const drawnCardIndexes = slots.filter((idx): idx is number => idx !== null);

  /** Drawer state */
  const autoOpenDoneRef = useRef(false);
  const [detailSlot, setDetailSlot] = useState<number | null>(null);
  const closeDetail = () => setDetailSlot(null);

  const threeSelected = drawnCardIndexes.length === 3;
  const allFlipped = threeSelected && drawnCardIndexes.every((idx) => flipped.has(idx));
  const [createDrawError, setCreateDrawError] = useState<string | null>(null);

  // reset focused card
  useEffect(() => {
    if (isMobile) {
      setFocusedCard((current) => current ?? CONSTS.MOBILE_DEFAULT_CARD);
    }
  }, [isMobile]);

  // show top bar once all flipped
  useEffect(() => {
    setShowReadingTopBar(allFlipped);
    return () => setShowReadingTopBar(false);
  }, [allFlipped, setShowReadingTopBar]);

  // Auto-open drawer once all flipped
  useEffect(() => {
    if (isDemo) return; // NO saving function for demo

    if (!cards || !allFlipped || autoOpenDoneRef.current) return;
    setDetailSlot(0);
    autoOpenDoneRef.current = true;

    (async () => {
      try {
        setCreateDrawError(null);
        await createDraw({
          mode: "pick-my-own",
          question,
          cards: (slots as [number, number, number]).map((num, idx) => ({
            name: cards[num].name,
            reversed: false,
            position: idx + 1,
          })),
        });
      } catch {
        setCreateDrawError("Failed to save this reading. Please report to admin.");
      }
    })();
  }, [isDemo, slots, question, cards, allFlipped]);

  // Close drawer on ESC
  useEffect(() => {
    if (detailSlot === null) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDetailSlot(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [detailSlot]);

  const resetForNewRun = () => {
    setSlots([null, null, null]);
    setOverSlot(null);
    setFlipped(new Set());
    setDetailSlot(null);
    setCreateDrawError(null);
    setFocusedCard(isMobile ? CONSTS.MOBILE_DEFAULT_CARD : null);
    setIsMobileControlDragging(false);
    mobileDragPointerRef.current = null;
    autoOpenDoneRef.current = false;
  };

  const { phase, cutA, cutB, startShuffle } = usePickMyOwnPhases(resetForNewRun);
  const shouldReserveMobileSpace = isMobile && phase === "stack";

  /** Auto-flip sequence after 3 are picked (0.5s delay, staggered) */
  useEffect(() => {
    if (!threeSelected) return;
    const [a, b, c] = slots as [number, number, number];

    const t0 = setTimeout(() => setFlipped((s) => new Set(s).add(a)), 500);
    const t1 = setTimeout(() => setFlipped((s) => new Set(s).add(b)), 500 + 220);
    const t2 = setTimeout(() => setFlipped((s) => new Set(s).add(c)), 500 + 440);

    return () => {
      clearTimeout(t0);
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [threeSelected, slots]);

  /** Sequence control */
  const nextSlotIndex = drawnCardIndexes.length; // 0=past, 1=now, 2=future
  const nextLabel = labels[nextSlotIndex] ?? null;

  const isPickFull = nextSlotIndex >= labels.length;
  const mid = Math.floor(CONSTS.COUNT / 2);
  const a = cutA ?? mid - Math.floor(CONSTS.COUNT * 0.18);
  const b = cutB ?? mid + Math.floor(CONSTS.COUNT * 0.18);

  const hasFocusedCard =
    phase === "spread" &&
    !isPickFull &&
    focusedCard !== null &&
    !drawnCardIndexes.includes(focusedCard);

  const updateMobileFocusedCardFromX = (clientX: number) => {
    const track = mobileTrackRef.current;

    if (!track) return;

    const rect = track.getBoundingClientRect();

    if (rect.width <= 0) return;

    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));

    const ratio = x / rect.width;

    const nextIndex = Math.round(ratio * (CONSTS.COUNT - 1));

    setFocusedCard(CONSTS.clampCardIndex(nextIndex));
  };

  const moveFocusedCard = (direction: -1 | 1) => {
    setFocusedCard((current) =>
      CONSTS.clampCardIndex((current ?? CONSTS.MOBILE_DEFAULT_CARD) + direction),
    );
  };

  /** Mobile slider helpers **/
  const onMobileSliderPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!isMobile || phase !== "spread" || isPickFull) {
      return;
    }

    if (mobileDragPointerRef.current !== null) return;

    e.preventDefault();

    mobileDragPointerRef.current = e.pointerId;

    setIsMobileControlDragging(true);
    setHasPlayedSliderHint(true);

    e.currentTarget.setPointerCapture(e.pointerId);

    updateMobileFocusedCardFromX(e.clientX);
  };

  const onMobileSliderPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (mobileDragPointerRef.current !== e.pointerId) {
      return;
    }

    e.preventDefault();

    updateMobileFocusedCardFromX(e.clientX);
  };

  const finishMobileSliderDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (mobileDragPointerRef.current !== e.pointerId) {
      return;
    }

    mobileDragPointerRef.current = null;

    setIsMobileControlDragging(false);

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  /** Drag helpers */
  const onDragStartCard = (e: DragEvent, idx: number) => {
    if (
      isMobile ||
      phase !== "spread" ||
      isPickFull ||
      drawnCardIndexes.includes(idx) // already selected
    ) {
      e.preventDefault();
      return;
    }

    e.dataTransfer.setData("text/plain", String(idx));
    e.dataTransfer.effectAllowed = "copy";
  };

  const selectCardIntoSlot = (slotIndex: number, cardIndex: number) => {
    setSlots((prev) => {
      const next = [...prev];
      next[slotIndex] = cardIndex;
      return next;
    });
  };

  const onDropToSlot = (slotIndex: number, e: DragEvent) => {
    e.preventDefault();
    setOverSlot(null);

    if (phase !== "spread") return;

    if (slotIndex !== nextSlotIndex || slots[slotIndex] != null) {
      return;
    }

    const raw = e.dataTransfer.getData("text/plain");
    const idx = Number(raw);

    if (raw.trim() === "" || !Number.isInteger(idx) || idx < 0 || idx >= CONSTS.COUNT) return;
    if (drawnCardIndexes.includes(idx)) return;
    if (isPickFull) return;

    selectCardIntoSlot(slotIndex, idx);
  };

  const onDragOverSlot = (slotIndex: number, e: DragEvent) => {
    if (phase !== "spread") return;

    // Only the next slot (and empty) is droppable
    if (slotIndex !== nextSlotIndex || slots[slotIndex] != null) {
      e.dataTransfer.dropEffect = "none";
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (overSlot !== slotIndex) setOverSlot(slotIndex);
  };

  const onDragLeaveSlot = (slotIndex: number) => {
    if (overSlot === slotIndex) setOverSlot(null);
  };

  const onTrayCardClick = (slotIdx: number, cardIdx: number) => {
    if (!threeSelected) {
      return;
    }
    if (!flipped.has(cardIdx)) {
      setFlipped((s) => new Set(s).add(cardIdx));
      return;
    }

    setDetailSlot(slotIdx);
  };

  const onCardClick = (idx: number) => {
    if (phase !== "spread" || isPickFull) return;

    if (isMobile && idx !== focusedCard) {
      setFocusedCard(idx);
      return;
    }

    if (drawnCardIndexes.includes(idx)) return;

    if (slots[nextSlotIndex] != null) return;

    selectCardIntoSlot(nextSlotIndex, idx);
  };

  const { copyPrompt } = useChatGptPrompt({
    question,
    cards,
    cardIndexes: drawnCardIndexes,
  });

  if (!question) {
    return <Navigate to={isDemo ? ROUTES.demo : ROUTES.protectedHome} replace />;
  }
  if (isPending) return null;
  if (error || !cards) return <p style={{ color: "red" }}>Failed to load cards.</p>;

  /** Details drawer derived values */
  const detailCardIdx = detailSlot !== null ? slots[detailSlot] : null;
  const detailCard = detailCardIdx != null ? cards[detailCardIdx] : null;

  return (
    <div className={styles.container} style={geo.rootVars}>
      {phase !== "spread" && <h5 className={styles.hint}>Focus on your question</h5>}

      {/* Fan stage with phase class */}

      <div
        className={[styles.fan, styles[phase], isPickFull ? styles.isPickFull : ""].join(" ")}
        style={geo.fanVars}
        role="list"
      >
        <div className={styles.anchor}>
          {/* Starter overlay: visible only while idle, sized to the deck footprint */}
          {phase === "idle" && (
            <button
              type="button"
              className={styles.starterOverlay}
              onClick={startShuffle}
              aria-label="Click the deck to start shuffling"
            >
              <span className={styles.starterHint}>Tap to shuffle</span>
            </button>
          )}

          {geo.backs.map((src, i) => {
            const t = CONSTS.COUNT > 1 ? i / (CONSTS.COUNT - 1) : 0.5;
            const angle = -geo.totalAngleDeg / 2 + geo.totalAngleDeg * t;

            // For weave: split by half; cluster (1..3) rhythm
            const pile = i < mid ? 0 : 1;
            const weaveCluster = (i % 3) + 1;

            // For triple: assign left/mid/right based on cutA/cutB
            const tri = i < a ? 0 : i < b ? 1 : 2; // 0=left,1=mid,2=right

            const vars: CSSVars = {
              "--angle": `${angle}deg`,
              "--delay": `${i * CONSTS.STAGGER_MS}ms`,
              "--sweep": `${geo.sweepDelays[i]}ms`,
              "--cx": `${geo.chaos[i].dx}px`,
              "--cy": `${geo.chaos[i].dy}px`,
              "--crot": `${geo.chaos[i].rot}deg`,
              "--cdelay": `${geo.chaos[i].delay}ms`,
              "--cdur": `${geo.chaos[i].dur}ms`,
              "--pile": String(pile),
              "--weaveCluster": String(weaveCluster),
              "--tri": String(tri),
              "--isTri0": tri === 0 ? "1" : "0",
              "--isTri1": tri === 1 ? "1" : "0",
              "--isTri2": tri === 2 ? "1" : "0",
              "--stackJitter": `${(i % 7) * 2}px`,
              "--i": String(i),
            };

            const picked = drawnCardIndexes.includes(i);
            const isTopCardAttention = phase === "idle" && i === CONSTS.COUNT - 1;
            const isFocused = hasFocusedCard && i === focusedCard;
            const canPick = phase === "spread" && !picked && !isPickFull;

            return (
              <div key={i} className={styles.slot}>
                <button
                  type="button"
                  draggable={!isMobile && canPick}
                  onMouseEnter={() => {
                    if (!isMobile && canPick) {
                      setFocusedCard(i);
                    }
                  }}
                  onFocus={() => {
                    if (!isMobile && canPick) {
                      setFocusedCard(i);
                    }
                  }}
                  onDragStart={(e) => onDragStartCard(e, i)}
                  className={[
                    styles.card,
                    picked ? styles.isPicked : "",
                    isTopCardAttention ? styles.attention : "",
                    isFocused ? styles.focusedCard : "",
                  ].join(" ")}
                  style={vars}
                  onClick={() => onCardClick(i)}
                  aria-label={
                    isFocused ? `Card ${i + 1}, currently focused` : `Tarot card ${i + 1}`
                  }
                  aria-current={isFocused ? "true" : undefined}
                  aria-disabled={!canPick}
                >
                  <img src={src} alt="" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* ================================
          MOBILE FAN CONTROLLER
      ================================= */}

      {isMobile && (phase === "spread" || shouldReserveMobileSpace) && (
        <div
          className={[
            styles.mobileFanControl,
            shouldReserveMobileSpace ? styles.reserveSpace : "",
          ].join(" ")}
        >
          <div
            className={styles.mobileSliderTouchArea}
            onPointerDown={onMobileSliderPointerDown}
            onPointerMove={onMobileSliderPointerMove}
            onPointerUp={finishMobileSliderDrag}
            onPointerCancel={finishMobileSliderDrag}
            onLostPointerCapture={finishMobileSliderDrag}
          >
            <div ref={mobileTrackRef} className={styles.mobileSliderTrack}>
              <div
                className={styles.mobileSliderProgress}
                style={{
                  width: `${mobileControlPercent}%`,
                }}
              />

              <div
                className={[
                  styles.mobileSliderThumb,
                  isMobileControlDragging ? styles.dragging : "",
                  !hasPlayedSliderHint ? styles.sliderHint : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                style={{
                  left: `${mobileControlPercent}%`,
                }}
                onAnimationEnd={(e) => {
                  if (e.target === e.currentTarget) {
                    setHasPlayedSliderHint(true);
                  }
                }}
                role="slider"
                tabIndex={isPickFull ? -1 : 0}
                aria-label="Choose tarot card"
                aria-valuemin={1}
                aria-valuemax={CONSTS.COUNT}
                aria-valuenow={mobileCardIndex + 1}
                aria-disabled={isPickFull}
                onKeyDown={(e) => {
                  if (isPickFull) return;
                  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                  e.preventDefault();
                  setHasPlayedSliderHint(true);
                  moveFocusedCard(e.key === "ArrowLeft" ? -1 : 1);
                }}
              >
                <span className={styles.mobileThumbGrip} aria-hidden="true" />
              </div>
            </div>
          </div>
        </div>
      )}
      {/* ======= Drop area under spread (sequence enforced) ======= */}
      {(phase === "spread" || shouldReserveMobileSpace) && (
        <>
          <div
            className={[styles.dropWrap, shouldReserveMobileSpace ? styles.reserveSpace : ""].join(
              " ",
            )}
            aria-label="Drop area for your 3 cards"
          >
            <div className={styles.dropHint}>
              {isMobile ? "Choose 3 cards" : "Drag 3 cards"} —{" "}
              <span className={styles.step}>
                {nextLabel ? `Next: ${nextLabel.toUpperCase()}` : "All set"}
              </span>
            </div>
            <div className={styles.dropRow}>
              {labels.map((label, slotIdx) => {
                const cardIdx = slots[slotIdx];
                const filled = cardIdx != null;
                const flipOn = cardIdx !== null && flipped.has(cardIdx);
                const isNext = slotIdx === nextSlotIndex && !filled;
                const canSelectFocusedCard = isNext && hasFocusedCard && focusedCard !== null;
                return (
                  <div
                    key={slotIdx}
                    className={[
                      styles.dropSlot,
                      filled ? styles.filled : "",
                      overSlot === slotIdx ? styles.over : "",
                      isNext ? styles.next : styles.blocked,
                    ].join(" ")}
                    onClick={canSelectFocusedCard ? () => onCardClick(focusedCard) : undefined}
                    onDragOver={(e) => onDragOverSlot(slotIdx, e)}
                    onDragLeave={() => onDragLeaveSlot(slotIdx)}
                    onDrop={(e) => onDropToSlot(slotIdx, e)}
                    role="region"
                    aria-label={`Drop zone ${slotIdx + 1} (${label})`}
                  >
                    {filled ? (
                      <button
                        type="button"
                        className={`${styles.trayCard} ${flipOn ? styles.flipped : ""}`}
                        onClick={() => onTrayCardClick(slotIdx, cardIdx!)}
                        aria-label={`Reveal or open details for slot ${slotIdx + 1}`}
                      >
                        <div className={styles.trayInner}>
                          <div
                            className={styles.back}
                            style={{ backgroundImage: `url(${backImg})` }}
                          />
                          <div
                            className={styles.front}
                            style={{ backgroundImage: `url(${imageUrlByIndex(cardIdx!)})` }}
                            aria-hidden={!flipOn}
                          />
                        </div>
                      </button>
                    ) : (
                      <span className={styles.dropLabel}>{label}</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          {allFlipped && (
            <>
              {isDemo && (
                <div className={styles.demoInfo}>Demo mode: this reading won't be saved.</div>
              )}
              {createDrawError && <div className={styles.saveError}>{createDrawError}</div>}
              <div className={styles.buttonGroup}>
                <button type="button" className={styles.askChatGpt} onClick={copyPrompt}>
                  Ask ChatGPT to explain it
                  <GotoIcon />
                </button>
                <button
                  type="button"
                  className={styles.nextQuestion}
                  onClick={() =>
                    navigate(isDemo ? ROUTES.demo : ROUTES.protectedHome, { replace: true })
                  }
                >
                  Ask the next question?
                </button>
              </div>
            </>
          )}
          {detailSlot !== null && detailCardIdx != null && (
            <>
              <div className={styles.detailsScrim} onClick={closeDetail} />
              <aside
                className={`${styles.detailsPanel} ${styles.open}`}
                role="dialog"
                aria-modal="true"
                aria-label="Card details"
              >
                <header className={styles.detailsHeader}>
                  <div className={styles.detailsTabs}>
                    {labels.map((label, i) => {
                      const enabled = slots[i] != null;
                      return (
                        <button
                          key={label}
                          type="button"
                          className={[
                            styles.detailsTab,
                            i === detailSlot ? styles.active : "",
                          ].join(" ")}
                          onClick={() => enabled && setDetailSlot(i)}
                          disabled={!enabled}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className={styles.detailsClose}
                    onClick={closeDetail}
                    aria-label="Close"
                  >
                    ✕
                  </button>
                </header>
                <div className={styles.detailsContent}>
                  <div className={styles.detailsHero}>
                    <img
                      src={imageUrlByIndex(detailCardIdx)}
                      alt={detailCard?.name ?? `card ${detailCardIdx}`}
                    />
                  </div>

                  <div className={styles.detailsBody}>
                    <h3 className={styles.detailsTitle}>
                      {detailCard?.name ?? `#${detailCardIdx}`}
                    </h3>
                    {detailCard?.meaning_up && (
                      <p className={styles.detailsMeaning}>{detailCard.meaning_up}</p>
                    )}
                  </div>
                </div>
              </aside>
            </>
          )}
        </>
      )}
    </div>
  );
};

export default PickMyOwn;
