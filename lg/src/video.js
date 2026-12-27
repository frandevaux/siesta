/** Lo que cambia de una tele a otra al reproducir. En LG alcanza con el elemento <video> del navegador. */
export { tvOrder } from './languages.js'

export const SPEEDS = [.5, .75, 1, 1.25, 1.5, 2]
export const ZOOMS = [['zoom_original', 'contain'], ['zoom_crop', 'cover'], ['zoom_stretch', 'fill']]

export const newVideo = () => document.createElement('video')
export const setZoom = (video, zoom) => { video.style.objectFit = zoom }
