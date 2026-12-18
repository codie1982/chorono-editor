/** sRGB hex to straight channels and the unit-range sRGB transfer pair. */
const rgb = hex => [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)
const linear = n => n <= .04045 ? n/12.92 : ((n+.055)/1.055)**2.4
const srgb = n => n <= .0031308 ? n*12.92 : 1.055*n**(1/2.4)-.055

module.exports = { rgb, linear, srgb }
