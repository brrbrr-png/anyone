// Puts the drawings on the page. The drawings are our own SVG text, so they can go in without React.
import gsap from 'gsap';
import { useLayoutEffect, useRef } from 'react';
import { LIVE } from './bag.js';
import { DRAW, INK } from './drawings.js';
import { iconArt } from './route.js';

// "html" is the picture, and "play" starts its animation. "play" can return a function that stops it.
// The scene starts again only when "scene" changes, not each time that new data arrives.
export function Scene({ scene, html, play, className = '' }) {
  const box = useRef(null);
  useLayoutEffect(() => {
    const el = box.current,
      before = LIVE.length;
    el.innerHTML = html;
    let stop;
    const context = gsap.context(() => {
      stop = play?.(el);
    }, el);
    const mine = LIVE.slice(before);
    return () => {
      stop?.();
      context.revert();
      for (const bag of mine) {
        gsap.killTweensOf(bag.s);
        LIVE.splice(LIVE.indexOf(bag), 1);
      }
    };
  }, [scene]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={box} className={`scene ${className}`} />;
}

export const Drawing = ({ name, ...rest }) => (
  <svg viewBox="0 0 100 100" aria-hidden="true" {...rest} dangerouslySetInnerHTML={{ __html: DRAW[name] }} />
);

export function Icon({ name }) {
  const { size, inner, sticker } = iconArt(name);
  const look = sticker
    ? { className: 'small', stroke: INK, strokeWidth: 1.4 }
    : { stroke: 'currentColor', strokeWidth: 2.4 };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...look}
      dangerouslySetInnerHTML={{ __html: inner }}
    />
  );
}
