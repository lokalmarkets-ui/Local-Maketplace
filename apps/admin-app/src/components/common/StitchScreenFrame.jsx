import { forwardRef } from 'react';

export const StitchScreenFrame = forwardRef(function StitchScreenFrame({ screen, onLoad, onError }, ref) {
  return (
    <iframe
      ref={ref}
      className="stitch-screen-frame"
      title={screen.title}
      src={`/stitch-admin/${screen.sourceDir}/code.html`}
      onLoad={onLoad}
      onError={onError}
    />
  );
});
