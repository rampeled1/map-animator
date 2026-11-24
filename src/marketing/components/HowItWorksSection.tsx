import React from 'react';
import { useWebsiteConfig } from '../content';

const STEP2_PHOTO_1 = 'data:image/jpeg;base64,/9j//gAQTGF2YzYyLjI4LjEwMgD/2wBDAAgGBgcGBwgICAgICAkJCQoKCgkJCQkKCgoKCgoMDAwKCgoKCgoKDAwMDA0ODQ0NDA0ODg8PDxISEREVFRUZGR//xACZAAABBQEBAQAAAAAAAAAAAAAGBQMCBAcBAAgBAAIDAQEAAAAAAAAAAAAAAAIDAAQBBQYQAAIBAgQEBAQCCgEFAQEAAAECAxEEEgAhBTETQSJRBmFxMoEjFAeRM6FCcsHwJPFiUlOy4SWxNBVDEQABAwMCBAYCAwEBAAAAAAABAAIRAyExEkFhcVGBBBOhMpHRsSJCwSMUkv/AABEIAHgAUAMBIgACEQADEQD/2gAMAwEAAhEDEQA/ABrfNwvrm+3aS7aa5lZEjtpYpuWInRwMTIJlABQUPY2KtdDmVnaTbhbxwWttur7i0NAVvRgM4LESKOd8NMNR6EjjlKvriWzvLxcEcnMuJnoNRo5qyq1SqmtKLppme3b1NaTLdQmSBoyuEQqyjEuqkMahT01Wh8M7/wBLmmCJCV5Qnb/zPqvpO1EiWduHqZVijV9a94QBqn365exNTEOn6851s34s7ReRxpuCTWE1BV6GSFjwxVXvWvGhUgeOTO13C3voi9tcRXEZocUThhr401HzzcpPZVH6uB4bjmlzp4pT0AqfCufU9c1jKCvtmcbOKN+z4ZIsIU1Ap0jMSVXTMvjOh4dMt8unT3zBxUXCwJ0r6nMGYtoDoM9bTRfnmGEg/wAMmEJXzHLYkX159fF/UTCNyQyCkz9jDSSM14MNMvR39xZAWlzDy0lJ+opWgJPdRgMJr7rTXTM90SXbNyM8lJY3up5VkRcLrgc17a4XK/5A18ckb21p5hsMUU1u7EDnKjNH3CpUsjd6N4DUjoSM8apUg9QV0adPWOh/KSI1juFPJRSjDvWSmL95DpT88qu2XMlnKrQTyQOCNI2dFJUaDorMOBWhB6jIcYtw2m4liUuUj1MZBDGP/kCn4lp+0tRpkmjaz3K0iurWYCQmklCAVf8AzWop4V6g145gOkgjfdZoseGQd+S2baN4h3e2Ekbd60E0fBkkoK6a6V4EaZUxMflnKPKt81tu1pgrgmcRu9DR0cd3HiValdfAjOn9c9bwtXz6cke2xVGvT8pw4q3HPhOnj/IzaSUSAg6HKYPTXNpKYSaCvTXLHtGd0DXFWEAqRrnuA8QK5gjqlCTr4Z68+naaexysgyjkRdfPF1ZCK6uzFPIIxNKEVmrGuKQllQmuA4uoNOmXdvs7yJmeN4Li0hGNkLxxucK1KvGVLE1PaUqp659uW0Xtje3Elv8A+RtudK5RD9dFMjBkkiU95HimpAFVyzByL4FLZsPAGCQ/UVtagBgAPZhizxS/VY2n4P0rzSWEagQduh7pQvZrG4Y3KrJPI0JP2xU4xTVnil1Wvce00DUoD0ygfYwzRtf7Uv1IA3NtmA+og6FNKth8F1pXiMrFpbXdrznmiZkiQAMz0kjZiBiSleZQaYT+eVa3Wznlry+6Pl/1MIwtiC0JoANKmhroNRQZwnQbSQnt/wBBBifVIVlf/wDzXkMooTXk0bmW1ylGLYNexaUfEKEa1zpHlLzb/wDsyi1u1QXOEskkSlYZgOgDFqOONFYgjOc7ttLWd27xGiTxB6KMIAGJXBHUspBPUccp9nS2ljlhLrNFIrRlSVIdW7SRUAg+J009c2vC13U7t9u4VXxNMEwRfZfQ+hNQD8uGe5AI/wAVdiSJfuzPBPoJIkQSAHSpBDDT0OuX7f8AFDyxcSrH91PFUgY5YGCAn/YgsR7kUz0R4ik4D929yqMcCjhnxfLMcXzzRtNws9wVmtLqC5C0xGGVHpXhiwk0r65sYzlogiQQeIWXQ/uVlBdGQd0b48X0iFNVY0JpStPy9cju6+XNtuHSe+D21xiVVvIPptKSdFmQYlahpQtU0PHJtcRRytJ6SNqOOp4aZoSWJmqZMLRilUYNwqa9aehB60z5UOc0m675DXiCJQadn3GxUtFydztwDQggS6cCwBZSR1pVspP3lIpZEV4PtmeSTmFQ8mMrVKAaUNaVBp75O7rablbjm2+GNKcImCE1+JdFVRi+LFrr0ynXOxvuQKXawpcKCeckfewp8DPSOvQ17/XLGP6pRpke31/pAt5eTXlm7yrJC9vcUWPCSXUrXGhrXCVIB8TpmhZM0zBi2IE1/wBKcPhIFKD2B9crO87bd7a6reIeXIuFbmDtQ0BorjVQw4ngTkYaCSF1KtiwCuJXAZuJ4A1J8M2WVW6T0+IVOq+HjVkWuk28gb7u4EZjYGRsNCSaFj4UAI61y+m0yiHG0wjJairyxRh0OOp9tdc3S+OSWjYcRBYmMLxGgPiT1Iz0S24iQtLhKUOEkEHuPcK9TTh6ZdaBhAGtMmE9s6b1tUqXVhdtDOVpICAqlKjRqAqw60Nc6FsP4guSkG9GKBpAvLuUQrHiP7MupAJ4hgAPEdchG1XqxJAZnKRo7E1KNxGFgxDVIwmug6DMd9lgx8tSr6IwZWGFhrQBvbh4cMlTrvpPgGOGyx9FjmahY81usygT14CQtpWoxjw6dwroOoy2AShQAhtGXqCKCq1rrWlPfL9FkUpX4XcexVzw9cs464SFOIUOg6H4vl1zypyurGIXQBSi0rXt6accJ9OmfPGsmrLhcahhxAXoaHUenXMmNNSBhJ9qf3OXFodP7j+fDMRJOuLKOeNop0jkhlBxowxLQ+C6CnvqOmc/8yeSxZ0ms/0AXWhZsGHQYq1bCf8AY1HjnUSgNRofQ+uWJbdHjcOMOmtT2+9eFPX88w4hKr0GV26XDkYWDT2UsAdJ46GoFHFDwPA8PUZoPtqKQTzDHTgoqy+pGlQf8c7Zc+WY7yIxTANT9HJhAKDwJ0DDoAa/LI7N+H06yqY5lMLHR1Qko2tVdMVfYjJ061Wni7dwuefB16TgGkPbxMLO0I7II4nZKNo4pQthoKdpYmmv6s1gigyBoEA41DNRelBVtT+edQvPKHl+bDHZX8Yu+bgAndiryf8ADUKutR2ka9DXIle+XrmCZozCWFdDEebGelMaE8aaY1zZdUdE6XCLmxxwJGENem8AYN/4kHtjIRdufnmdbgGzSBIlmlxo9ZJJ8Jpyo8BAjJbi/cRpocwt/wASRjhW5297NLhOx5GZyTWgAiiDSAMT2iQIaDXIVLbSb5Lf29qtjYTQ38rsshWOBQsuDnpJh7pOIYvWpOmVax8rXtxIxuuVaSqiEXgdCSw0aVFUvh0py6YSetBlDmsZOqJnuuq0udAAOO1kUbhv25WNtHBbRrI6xY3lumLuIRxlwK6YpDqVQkcNcj1z5q3+8+3EO42trIjrJj5YiGEwsSzQSMDKprQKGYYtema17t+2+W7qEv8AdXr3SmBLggmiDDWQFhzDWuow6a0z2ZL+9mlhgigsLWONkW75aPM0zEEvE3aVxEUJphNa5wEWtbqRHNFpkG99wDsllfOF0u01N3Nzzh5kz8kzmYkxyRpCiKIohJTAQWOvHLyebb3dbT7Wfb4mSQLi5k0ivhikKu7U0csy4VVDTFx0yg221XN0sbW9um4fV/q5JblB9aJhTEkKCjYhifFUHxOVS62yXkzCKG0tg01XhZ6YlZ2czDApZVLFjgVQgOpzC5k7ST8cVNBidh6pWsfOW4XrXcgsR9svZCFxSOCgGPnEMuGtRhBFaV8M9tfO16cOOPbpDLJKVmiaR05ak/TA5iqXQCmrM2vXI5vG+W1rtVvaQsAlqsZnaOPmwc1T9MPcPhrhrVgqknpwzQiXdbTYLjcLqOzkDzKbe2t0Bw82RQxw4QF5ZYGikkE651sgTAbLog78QUJDSb3z25puPbdtluDf4L5JJW5vK57KhkkLtoXq7Mh7VUCjNrUA5vvfTW9qZU3u9vBBgrbSqBKsgloDgLY4+qsTpT0ynw+WPPkdpIttBFJBNjkX60fMXGCGw4iGrriXppmFz+G0217ZdbhuN5eDkssklsijHOKoD3hm72JIWoambAL7g1bYjMjoUh3lgginMXkoa3TcVkubxJJMMUt7KvKQdgUSkHrpX9ROSS03a8Mtra7bCslABikYOcKj43k0IIAqzHKjun4Xa3E6F3kWSaTAiishJYhNTQVNNcpG2bNf+WrmaWPmc+CJXjDDtljkWk0VcJVmDBiQdcIFMhWbTeDgkTYiyKlUqA4N92oovNs3Hdwkb3lss3LIUmFmaKp7gGAKAnThQ0y1PY2XkPYxPfSy7jJJMI1irhZh8ThQ5bCOrHp888s7rzHdOlwORBbSqKtEKyxrSvaGAq5GgrUVzavthfzLNbLcK8fKLyJF3SBgxXGrsw+JqCpHy4ZrU2Ew0uHlzcNA/OVYqu0gkTrIsXfWE7tO52DbXAIbgLNMGloCoMfMYEqz4QC6LhUmhxUoaZd37eZ7aGA7NDbS3lxjSW4kAlpBEuJlUFjTE5wkGmX9r8oyqQktqimJsSymnLatQMIHdVVAUggacMle07ILNCJikrYiVpGFVErotNSfU9fbJNoAVNUzcmCgdXlhEdLrG7byTvu9vLEcKRSSLJLhDKgMiCQChppSg9G0zpnlTynJtJJuIoqKmBUDF1OILiYhyQNR4ak16ZMkjUaKMvBPH+/tl5dNotlImL9k0IiV0oB6cPzyh+aNql3bb7mziYq80Xa2ooQQVIP7wGSBnHD4R6+OZknCgoa08P45z7USbLEpdwQz1LdPX5DIzvXlmbcnR4VjjwRShK1qsj4cL1rxFD+eS39s+7f9WfD4T8s5FzzRC0ckJ7Z5Yvlkilu51UJxtoxjTUajG1DxoQVApkrit1jWigDTXLq9fYZkOB+ecwoSTkqAA4ZcCjhx9P8AvlofG37n8cvJ8Y9jkkK7otAaVpUDMSS3HiP1D2zyX9Iv7pzL/wDo3y/9Zii8BhP819/lmQrgPj48a/LTMT+kPt/DMz8Jzii//9k=';
const STEP2_PHOTO_2 = 'data:image/jpeg;base64,/9j//gAQTGF2YzYyLjI4LjEwMgD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xAB4AAACAwEBAQAAAAAAAAAAAAAFBAMCBgEABwEAAwEBAAAAAAAAAAAAAAAAAgMBBAAQAAICAgECBgMBAAMBAAAAAAECAAMRBAUSIUExURMiBhRhMhXBoVIWEQADAQACAwEBAQEBAAAAAAAAAQIRAyESMSIEE1FBMv/AABEIAF8AeAMBIgACEQADEQD/2gAMAwEAAhEDEQA/AAd3GVKuQYPt0XZ/iMzg5wv2LQjxN9VxBbEw/ohKzly7/hFo8baD3Bjb8cLcAx6+6imvK4gm/myl2BFtfR1UGuJ4mmpckyHmKtbPY+UQ/wDonROxiO3ydtrf1nMLMRJ8d9oJawq6hDOpbVRXnMzWjccAkxx91+jAaDTH8cIPjnkU9ORF9/7AApwRAIe5m8ZS/wBxvPMHsdM4Sbu6domR0OynEg6ugxnVAdxDgHkG6lIqY/qBOb2jWSJqNfWFmu3bwmY+yapR2yMQ1XeCbEdCw3NHPbiHHt7bRz8gesatwU32BKr3LCFuP3nqAg+jWwfKO0oBB5kI46xj9vK2WKB3i3UXbJnQgAne0GJD5OReJxiMSPPzkhAlEx1y30hcP7HdXOBCOjqnZtVYhrOigQ59cap9jvjzme39G/8AM/QQp+ugVhiPCDeS4727CAJrrXrWgY9IH2667bDn9yeY8yO1Uyv2HjHeL07LCDiEX4yl2yR4wjoadFdfYCXzBsh109pMHxgX7Rx7XVM4E0R1ms2K1HlmEOW4KgcUzOBnp/4hRydi+SNR8hCulpT0l8WR3lNUU71nQPEyDof0mieToz1xPTwTHhLoneSLWJfpAk5qMq6KkEiUPxk2QBF7mg8ddHVRxnzKhiGlc95cYJhX3JeJfRPXYTiFvr9tiXg/uCtWvqcTQcJpgtmZ7j6N35usNCdotrrk+EHbewyEkRu1emoD9Qbvt0g59ILlmhET8l09ge8d4vfew95m7tke75+MM8KQwBzBaZ1Gi1nRLUcy32TmurSNSY/nETNwCecS2WS3PU3/AHLCeg1mGcv0nu2GcjzJnP8AOb/zCW7bVSfjiLfmx87iEvNBBOJz3J5zIiYVp0Yv5l3eROZ4kSrGdHFn/QXHZUmXrGWEjaTagywjGug+GcYS0NfODiG+Pf2SBEOPr+AjiDpYRF5ps4X6DCsLUHjB3M1kKceka07e0i5T5AzvFMeqMvdruCT384a+vdfR39Io6BmMI8OoQGDUJFbOcjyL0kjMFPy1rMflG+cU9ZPrBATLGSZWi7JbNt7D37yvvN6GcCd+070GNWYKe6IvZIy88RkSvjG+BnaLZnDPKMzpUQlPQFLspJ9U9LiQS6P0sMScixFh4zScUQ6iP2UfyRBHB7a5UGaJVqsqBB8Jm5WzTwV2hei3oOJ3bPuL2kV1TK+R5S62J04aCrZolg2ypg8b47qFmJJ+Mrnqk+rqhXDS7pWynKcebqwwEA26ViWEYmzCVvX0mI38KlrEqDBbyiYmjO6+oxPlJvwj6Qz/AJAo/oET34dcLzZP5owpEofOTFe0iYd5rRgbLIZ1vKUJxieJnb2R+jnjPETnjLZzOv0ReyfQ2mqtHfxmo4nkPcUKTMeD0uDCvE7jo4me41j+GspGsu1zYmRFbNVk7mTcbyJsCqRH9nWWynq/WYupweqBf5NdbAGPat1FgHcTO8tY9TnB8jF9XmL63AyZ0ldm2qqQnsY3U2tQPliZvR5m1k75kPJc5eDgEwb/APR02HuW3NYj4Yg/8mr1EBbHK3MuSTIf9S31M4Zp/9k=';

export const HowItWorksSection: React.FC = () => {
  const content = useWebsiteConfig();
  return (
    <section id="how-it-works" className="py-20 md:py-28 relative">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Heading */}
        <div className="text-center max-w-3xl mx-auto mb-16">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[rgba(20,184,166,0.12)] border border-[rgba(20,184,166,0.25)] text-[#14B8A6] text-xs font-bold tracking-wide uppercase mb-3">
            Simple 3-Step Process
          </div>
          <h2 className="display-font text-3xl sm:text-4xl md:text-5xl font-extrabold text-white tracking-tight">
            {content.howItWorks.sectionTitle}
          </h2>
          <p className="mt-4 text-base sm:text-lg text-[var(--color-text-secondary)]">
            {content.howItWorks.subtitle}
          </p>
        </div>

        {/* 3 Step Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {content.howItWorks.steps.map((step, idx) => (
            <div
              key={step.number}
              className="marketing-card p-6 sm:p-8 flex flex-col justify-between group"
            >
              {/* Card Header & Number */}
              <div>
                <div className="flex items-center justify-between mb-4">
                  <span className="mono-font text-2xl font-extrabold text-[var(--color-brand-primary)]">
                    {step.number}
                  </span>
                  <span className="marketing-badge text-[11px]">
                    {step.badgeText}
                  </span>
                </div>

                <h3 className="display-font text-xl font-bold text-white mb-3 group-hover:text-[#14B8A6] transition-colors">
                  {step.title}
                </h3>

                <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed mb-6">
                  {step.description}
                </p>
              </div>

              {/* Step Card Visual Illustration */}
              <div className="rounded-xl bg-[#0B111A] border border-white/5 p-4 overflow-hidden relative aspect-[16/10] flex items-center justify-center">
                {idx === 0 && (
                  /* Step 1 Visual: Route & Stops illustration */
                  <div className="w-full h-full flex flex-col justify-between text-xs">
                    <div className="flex items-center gap-2 p-2 rounded bg-[#182336]/60 border border-white/5">
                      <span className="w-2 h-2 rounded-full bg-[#14B8A6]" />
                      <span className="text-white font-medium truncate">Heydar Aliyev Int'l Airport</span>
                    </div>
                    <div className="flex items-center justify-center py-2">
                      <div className="h-6 w-0.5 border-l-2 border-dashed border-[#F97316]" />
                    </div>
                    <div className="flex items-center gap-2 p-2 rounded bg-[#182336]/60 border border-white/5">
                      <span className="w-2 h-2 rounded-full bg-[#F97316]" />
                      <span className="text-white font-medium truncate">Laza Waterfall</span>
                    </div>
                  </div>
                )}

                {idx === 1 && (
                  /* Step 2 Visual: Coherent miniature map preview with 3D terrain, winding route, and photo markers */
                  <div className="absolute inset-0 w-full h-full overflow-hidden select-none">
                    {/* Pure 3D Satellite mountain terrain crop (no editor sidebar or UI overlays) */}
                    <div
                      className="absolute inset-0 w-full h-full transition-transform duration-700 group-hover:scale-105"
                      style={{
                        backgroundImage: 'url(/assets/demo-poster.jpg)',
                        backgroundSize: '315% auto',
                        backgroundPosition: '97% 62%',
                        backgroundRepeat: 'no-repeat',
                      }}
                    />

                    {/* Subtle darkening & elevation gradient overlay */}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0B111A]/80 via-[#0B111A]/25 to-[#0B111A]/45" />

                    {/* Vector route, topography contours, and prominent photo marker overlay */}
                    <svg
                      className="absolute inset-0 w-full h-full"
                      viewBox="0 0 320 200"
                      preserveAspectRatio="xMidYMid meet"
                    >
                      <defs>
                        <filter id="step2RouteGlow" x="-20%" y="-20%" width="140%" height="140%">
                          <feGaussianBlur stdDeviation="2.5" result="blur" />
                          <feComposite in="SourceGraphic" in2="blur" operator="over" />
                        </filter>
                      </defs>

                      {/* Subtle topographic contour accents */}
                      <path
                        d="M -10 150 C 50 125, 110 140, 170 115 S 260 125, 330 90"
                        fill="none"
                        stroke="rgba(20,184,166,0.22)"
                        strokeWidth="1"
                        strokeDasharray="4 4"
                      />
                      <path
                        d="M -10 185 C 60 160, 130 170, 200 145 S 275 150, 330 125"
                        fill="none"
                        stroke="rgba(255,255,255,0.1)"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                      />

                      {/* Natural winding travel route */}
                      <path
                        d="M 30 156 C 72 146, 98 130, 118 112 S 178 130, 215 104 S 262 84, 288 58"
                        fill="none"
                        stroke="#F97316"
                        strokeWidth="3.8"
                        strokeLinecap="round"
                        filter="url(#step2RouteGlow)"
                      />

                      {/* Route Start Waypoint */}
                      <circle cx="30" cy="156" r="4.5" fill="#14B8A6" stroke="#0F172A" strokeWidth="1.5" />

                      {/* Route End Waypoint */}
                      <circle cx="288" cy="58" r="4.5" fill="#F97316" stroke="#FFFFFF" strokeWidth="1.5" />

                      {/* Photo Marker 1 (Mountain Canyon Pass - Larger & Prominent) */}
                      <g className="transition-transform duration-300 group-hover:-translate-y-0.5">
                        {/* Ground Contact Pin */}
                        <ellipse cx="118" cy="112" rx="5.5" ry="2.8" fill="rgba(0,0,0,0.65)" />
                        <circle cx="118" cy="112" r="3.5" fill="#14B8A6" stroke="#0F172A" strokeWidth="1.4" />
                        {/* Dashed Leader Line */}
                        <path
                          d="M 118 112 L 94 78"
                          stroke="rgba(255,255,255,0.9)"
                          strokeWidth="1.6"
                          strokeDasharray="3 2.5"
                          fill="none"
                        />
                        {/* Floating Photo Card */}
                        <rect
                          x="68"
                          y="20"
                          width="52"
                          height="58"
                          rx="5"
                          fill="#FFFFFF"
                          stroke="#0F172A"
                          strokeWidth="1.5"
                        />
                        <image
                          href={STEP2_PHOTO_1}
                          x="70"
                          y="22"
                          width="48"
                          height="54"
                          preserveAspectRatio="xMidYMid slice"
                        />
                        {/* Number Badge 1 */}
                        <g transform="translate(120, 20)">
                          <circle cx="0" cy="0" r="7" fill="#14B8A6" stroke="#FFFFFF" strokeWidth="1.2" />
                          <text
                            x="0"
                            y="2.8"
                            textAnchor="middle"
                            fill="#0F172A"
                            fontSize="8.5"
                            fontWeight="bold"
                            fontFamily="monospace"
                          >
                            1
                          </text>
                        </g>
                      </g>

                      {/* Photo Marker 2 (Alpine Valley - Larger & Prominent) */}
                      <g className="transition-transform duration-300 group-hover:-translate-y-0.5">
                        {/* Ground Contact Pin */}
                        <ellipse cx="215" cy="104" rx="5.5" ry="2.8" fill="rgba(0,0,0,0.65)" />
                        <circle cx="215" cy="104" r="3.5" fill="#F97316" stroke="#0F172A" strokeWidth="1.4" />
                        {/* Dashed Leader Line */}
                        <path
                          d="M 215 104 L 222 92"
                          stroke="rgba(255,255,255,0.9)"
                          strokeWidth="1.6"
                          strokeDasharray="3 2.5"
                          fill="none"
                        />
                        {/* Floating Photo Card */}
                        <rect
                          x="193"
                          y="48"
                          width="58"
                          height="48"
                          rx="5"
                          fill="#FFFFFF"
                          stroke="#0F172A"
                          strokeWidth="1.5"
                        />
                        <image
                          href={STEP2_PHOTO_2}
                          x="195"
                          y="50"
                          width="54"
                          height="44"
                          preserveAspectRatio="xMidYMid slice"
                        />
                        {/* Number Badge 2 */}
                        <g transform="translate(251, 48)">
                          <circle cx="0" cy="0" r="7" fill="#F97316" stroke="#FFFFFF" strokeWidth="1.2" />
                          <text
                            x="0"
                            y="2.8"
                            textAnchor="middle"
                            fill="#FFFFFF"
                            fontSize="8.5"
                            fontWeight="bold"
                            fontFamily="monospace"
                          >
                            2
                          </text>
                        </g>
                      </g>
                    </svg>

                    {/* Map Style Indicator Pill */}
                    <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#0B111A]/90 backdrop-blur-md border border-white/10 text-[10px] font-mono text-slate-200 shadow-md pointer-events-none">
                      <svg className="w-3 h-3 text-[#14B8A6]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                      </svg>
                      <span>3D Satellite · 20+ Styles</span>
                    </div>

                    {/* Subtle Elevation Accent */}
                    <div className="absolute bottom-2 left-2.5 z-10 flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/65 backdrop-blur-sm border border-white/10 text-[9px] font-mono text-slate-300 pointer-events-none">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#14B8A6]" />
                      <span>3D Terrain Elevation</span>
                    </div>
                  </div>
                )}

                {idx === 2 && (
                  /* Step 3 Visual: Enlarged Aspect Ratios Composition */
                  <div className="w-full h-full flex items-center justify-center gap-3 sm:gap-4 px-1">
                    {/* 9:16 Vertical (Selected / Teal Highlight) */}
                    <div className="h-[84%] aspect-[9/16] rounded-lg border-2 border-[#14B8A6] bg-[#14B8A6]/15 shadow-[0_0_24px_rgba(20,184,166,0.22)] flex flex-col items-center justify-between p-2 relative overflow-hidden">
                      <div className="w-4 h-0.5 rounded-full bg-[#14B8A6]/60" />
                      <svg className="w-7 h-7 text-[#14B8A6]/70" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 17 C8 12, 14 14, 20 7" />
                        <circle cx="4" cy="17" r="2" fill="#14B8A6" stroke="none" />
                        <circle cx="20" cy="7" r="2" fill="#F97316" stroke="none" />
                      </svg>
                      <span className="text-[11px] font-mono font-bold text-[#14B8A6]">9:16</span>
                    </div>

                    {/* 1:1 Square */}
                    <div className="h-[64%] aspect-square rounded-lg border border-white/25 bg-white/[0.04] flex flex-col items-center justify-between p-2 relative">
                      <div className="w-3 h-0.5 rounded-full bg-white/20" />
                      <svg className="w-6 h-6 text-slate-400/60" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16 C9 13, 14 11, 20 8" />
                      </svg>
                      <span className="text-[11px] font-mono font-semibold text-slate-300">1:1</span>
                    </div>

                    {/* 16:9 Landscape */}
                    <div className="w-[42%] aspect-video rounded-lg border border-white/25 bg-white/[0.04] flex flex-col items-center justify-between p-2 relative">
                      <div className="w-4 h-0.5 rounded-full bg-white/20" />
                      <svg className="w-7 h-5 text-slate-400/60" viewBox="0 0 28 18" fill="none" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 13 C10 10, 16 11, 25 5" />
                      </svg>
                      <span className="text-[11px] font-mono font-semibold text-slate-300">16:9</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
