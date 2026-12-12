import { useEffect, useState } from 'react';
import { getFocusedApi } from '../bridge/focusedApi';

function fitsBoard() {
  return window.innerWidth >= 760 && window.innerHeight >= 400;
}

export function useWindowSize() {
  const [wide, setWide] = useState(fitsBoard);
  const [maximized, setMaximized] = useState(false);
  const api = getFocusedApi();

  useEffect(() => {
    // Windows can also resize or restore us via snapping, dragging and Win+Arrow.
    const sync = () => {
      setWide(fitsBoard());
      api.maximizeWindow().then(setMaximized).catch(console.error);
    };

    sync();
    window.addEventListener('resize', sync);

    return () => window.removeEventListener('resize', sync);
  }, [api]);

  const toggleMaximize = () => {
    api.maximizeWindow(!maximized).then(setMaximized).catch(console.error);
  };

  return { maximized, expanded: wide || maximized, toggleMaximize };
}
