import { AnimatePresence, motion } from 'motion/react';

const SPARKS = Array.from({ length: 10 }, (_, i) => {
  const angle = (i / 10) * Math.PI * 2;
  return {
    id: i,
    x: Math.cos(angle) * 145,
    y: Math.sin(angle) * 90,
  };
});

export default function MatchCanvasFlash({ flash, onDismiss }) {
  return (
    <div className="flash-layer" aria-live="polite">
      <AnimatePresence mode="wait">
        {flash && (
          <motion.button
            key={flash.id}
            type="button"
            onClick={onDismiss}
            className={`flash-card flash-${flash.kind}`}
            initial={{ opacity: 0, scale: 0.45, rotateX: 35, y: 26 }}
            animate={{ opacity: 1, scale: 1, rotateX: 0, y: 0 }}
            exit={{ opacity: 0, scale: 1.18, y: -24 }}
            transition={{ type: 'spring', stiffness: 260, damping: 18 }}
            title="Click to dismiss"
          >
            <div className="flash-sparks" aria-hidden="true">
              {SPARKS.map((sp) => (
                <motion.span
                  key={sp.id}
                  className="flash-spark"
                  initial={{ x: 0, y: 0, scale: 1, opacity: 1 }}
                  animate={{ x: sp.x, y: sp.y, scale: 0, opacity: 0 }}
                  transition={{ duration: 0.72, ease: 'easeOut' }}
                />
              ))}
            </div>

            <motion.div
              className="flash-badge"
              initial={{ scale: 0.5, rotate: -18 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 320, damping: 14, delay: 0.05 }}
            >
              {flash.badge}
            </motion.div>

            <div className="flash-copy">
              <div className="flash-title">{flash.title}</div>
              <div className="flash-sub">{flash.subtitle}</div>
              {flash.meta && <div className="flash-meta">{flash.meta}</div>}
            </div>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}