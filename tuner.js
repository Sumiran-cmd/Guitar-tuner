document.addEventListener('DOMContentLoaded', function() {
  // DOM Elements
  const startBtn = document.getElementById('start-btn');
  const stopBtn = document.getElementById('stop-btn');
  const currentNoteEl = document.getElementById('current-note');
  const currentOctaveEl = document.getElementById('current-octave');
  const currentFrequencyEl = document.getElementById('current-frequency');
  const accuracyTextEl = document.getElementById('accuracy-text');
  const meterNeedleEl = document.querySelector('.meter-needle');
  const sensitivitySlider = document.getElementById('sensitivity');
  const sensitivityValue = document.getElementById('sensitivity-value');
  const stringButtons = document.querySelectorAll('.string-btn');
  const volumeSlider = document.getElementById('sound-volume');
  const volumeValue = document.getElementById('volume-value');
  
  // Audio context and variables
  let audioContext;
  let analyser;
  let microphone;
  let isListening = false;
  let animationId;
  let lastStableFrequency = 0;
  let stableCount = 0;
  
  // Sound elements
  const perfectSound = document.getElementById('perfect-sound');
  const closeSound = document.getElementById('close-sound');
  let wasPerfect = false;
  let wasClose = false;
  let perfectTimer = null;
  let volumeControl = 0.7;
  
  // Target note for tuning (default to low E)
  let targetNote = 'E';
  let targetOctave = 2;
  let targetFrequency = 82.4069;
  
  // Note frequency data with precise values
  const noteFrequencies = {
      'E2': 82.4069,
      'A2': 110.0000,
      'D3': 146.8324,
      'G3': 195.9977,
      'B3': 246.9417,
      'E4': 329.6276
  };
  
  // Setup string buttons
  stringButtons.forEach(button => {
      button.addEventListener('click', function() {
          stringButtons.forEach(btn => btn.classList.remove('active'));
          this.classList.add('active');
          targetNote = this.dataset.note;
          targetOctave = parseInt(this.dataset.octave);
          targetFrequency = noteFrequencies[`${targetNote}${targetOctave}`];
          resetTunerDisplay();
          
          // Adjust FFT size based on string
          if (analyser) {
              analyser.fftSize = targetOctave <= 3 ? 32768 : 8192;
          }
      });
  });
  
  // Set default string (Low E)
  stringButtons[0].click();
  
  // Sensitivity control
  sensitivitySlider.addEventListener('input', function() {
      sensitivityValue.textContent = this.value;
  });
  
  // Volume control
  volumeSlider.addEventListener('input', function() {
      volumeControl = parseFloat(this.value);
      volumeValue.textContent = `${Math.round(volumeControl * 100)}%`;
      perfectSound.volume = volumeControl;
      closeSound.volume = volumeControl * 0.7;
  });
  
  // Initialize sound volumes
  perfectSound.volume = volumeControl;
  closeSound.volume = volumeControl * 0.7;
  
  // Start button click handler
  startBtn.addEventListener('click', async function() {
      try {
          // Request microphone access with optimal settings
          const stream = await navigator.mediaDevices.getUserMedia({ 
              audio: {
                  echoCancellation: false,
                  noiseSuppression: false,
                  autoGainControl: false,
                  sampleRate: 44100
              } 
          });
          
          // Create audio context if it doesn't exist
          if (!audioContext) {
              audioContext = new (window.AudioContext || window.webkitAudioContext)({
                  sampleRate: 44100
              });
          }
          
          // Create analyser node with appropriate FFT size
          analyser = audioContext.createAnalyser();
          analyser.fftSize = targetOctave <= 3 ? 32768 : 8192;
          
          // Apply a low-pass filter for low strings to reduce harmonic interference
          if (targetOctave <= 2) {
              const filter = audioContext.createBiquadFilter();
              filter.type = "lowpass";
              filter.frequency.value = 300;
              microphone = audioContext.createMediaStreamSource(stream);
              microphone.connect(filter);
              filter.connect(analyser);
          } else {
              microphone = audioContext.createMediaStreamSource(stream);
              microphone.connect(analyser);
          }
          
          isListening = true;
          startBtn.disabled = true;
          stopBtn.disabled = false;
          
          analyzePitch();
      } catch (error) {
          console.error('Error accessing microphone:', error);
          alert('Could not access microphone. Please ensure you have granted permission.');
      }
  });
  
  // Stop button click handler
  stopBtn.addEventListener('click', function() {
      stopTuner();
  });
  
  function stopTuner() {
      if (microphone && audioContext) {
          microphone.disconnect();
          if (microphone.mediaStream) {
              microphone.mediaStream.getTracks().forEach(track => track.stop());
          }
      }
      
      isListening = false;
      cancelAnimationFrame(animationId);
      
      startBtn.disabled = false;
      stopBtn.disabled = true;
      
      resetTunerDisplay();
  }
  
  function resetTunerDisplay() {
      currentNoteEl.textContent = '--';
      currentOctaveEl.textContent = '';
      currentFrequencyEl.textContent = '-- Hz';
      accuracyTextEl.textContent = 'Not tuned';
      accuracyTextEl.style.color = '#7f8c8d';
      meterNeedleEl.style.transform = 'translateX(-50%) rotate(0deg)';
      lastStableFrequency = 0;
      stableCount = 0;
      wasPerfect = false;
      wasClose = false;
      if (perfectTimer) {
          clearTimeout(perfectTimer);
          perfectTimer = null;
      }
  }
  
  // Main pitch detection and analysis function
  function analyzePitch() {
      if (!isListening) return;
      
      const bufferLength = analyser.frequencyBinCount;
      const dataArray = new Float32Array(bufferLength);
      analyser.getFloatFrequencyData(dataArray);
      
      // Find the peak frequency with appropriate method
      const { frequency, volume } = targetOctave <= 3 
          ? findFundamentalFrequency(dataArray) 
          : findPeakFrequency(dataArray);
      
      // Only process if there's sufficient volume
      if (volume > -70 && frequency > 0) {
          // Apply stability check (average over several readings)
          if (Math.abs(frequency - lastStableFrequency) < 0.5) {
              stableCount++;
          } else {
              stableCount = 0;
          }
          
          lastStableFrequency = frequency;
          
          // Only update display if frequency is stable
          if (stableCount > 2 || targetOctave >= 3) {
              // Find the closest musical note
              const { note, octave, cents, exactFrequency } = findClosestNote(frequency);
              
              // Update the display
              currentNoteEl.textContent = note;
              currentOctaveEl.textContent = octave;
              currentFrequencyEl.textContent = `${exactFrequency.toFixed(2)} Hz`;
              
              // Calculate how far from target note (in cents)
              let centsFromTarget = 0;
              if (note === targetNote && octave === targetOctave) {
                  centsFromTarget = cents;
              } else {
                  // If not the target note, calculate how far from target frequency
                  const semitones = 12 * Math.log2(frequency / targetFrequency);
                  centsFromTarget = semitones * 100;
              }
              
              // Apply smoothing to needle movement
              const currentRotation = parseFloat(meterNeedleEl.style.transform.match(/rotate\(([-0-9.]+)deg\)/)[1]) || 0;
              const newRotation = Math.max(-45, Math.min(45, centsFromTarget * 0.9));
              const smoothedRotation = targetOctave <= 3 
                  ? currentRotation * 0.7 + newRotation * 0.3  // More smoothing for low strings
                  : newRotation;
              
              meterNeedleEl.style.transform = `translateX(-50%) rotate(${smoothedRotation}deg)`;
              
              // Update accuracy text and sounds
              updateAccuracyText(centsFromTarget);
          }
      }
      
      // Continue the analysis loop
      animationId = requestAnimationFrame(analyzePitch);
  }
  
  // Improved fundamental frequency detection for low strings
  function findFundamentalFrequency(dataArray) {
      const sampleRate = audioContext.sampleRate;
      const fftSize = analyser.fftSize;
      let maxVolume = -Infinity;
      let peakIndex = 0;
      
      // Focus on lower frequencies for fundamental detection
      const lowFreqCutoff = 500;
      const highFreqCutoff = 1000;
      const cutoffBin = Math.floor(highFreqCutoff * fftSize / sampleRate);
      
      // Find peak in the lower frequency range
      for (let i = 0; i < cutoffBin; i++) {
          if (dataArray[i] > maxVolume) {
              maxVolume = dataArray[i];
              peakIndex = i;
          }
      }
      
      // Calculate frequency with interpolation
      let frequency = peakIndex * sampleRate / fftSize;
      if (peakIndex > 0 && peakIndex < dataArray.length - 1) {
          const alpha = dataArray[peakIndex - 1];
          const beta = dataArray[peakIndex];
          const gamma = dataArray[peakIndex + 1];
          const delta = 0.5 * (alpha - gamma) / (alpha - 2 * beta + gamma);
          const adjustedIndex = peakIndex + delta;
          frequency = adjustedIndex * sampleRate / fftSize;
      }
      
      // Harmonic validation for low strings
      if (frequency > 100) {
          let fundamentalCandidate = frequency;
          let isHarmonic = false;
          
          // Check possible divisions (2x, 3x, 4x lower)
          for (let divisor = 2; divisor <= 4; divisor++) {
              const possibleFundamental = frequency / divisor;
              const fundamentalBin = Math.floor(possibleFundamental * fftSize / sampleRate);
              
              if (fundamentalBin > 0 && fundamentalBin < dataArray.length && 
                  dataArray[fundamentalBin] > maxVolume - 20) {
                  fundamentalCandidate = possibleFundamental;
                  isHarmonic = true;
                  break;
              }
          }
          
          if (isHarmonic) {
              frequency = fundamentalCandidate;
              // Recalculate maxVolume around the fundamental frequency
              const fundamentalBin = Math.floor(frequency * fftSize / sampleRate);
              maxVolume = dataArray[fundamentalBin];
          }
      }
      
      return { frequency, volume: maxVolume };
  }
  
  // Regular peak frequency detection for higher strings
  function findPeakFrequency(dataArray) {
      const sampleRate = audioContext.sampleRate;
      const fftSize = analyser.fftSize;
      let maxVolume = -Infinity;
      let peakIndex = 0;
      
      for (let i = 0; i < dataArray.length; i++) {
          if (dataArray[i] > maxVolume) {
              maxVolume = dataArray[i];
              peakIndex = i;
          }
      }
      
      let frequency = peakIndex * sampleRate / fftSize;
      
      if (peakIndex > 0 && peakIndex < dataArray.length - 1) {
          const alpha = dataArray[peakIndex - 1];
          const beta = dataArray[peakIndex];
          const gamma = dataArray[peakIndex + 1];
          const delta = 0.5 * (alpha - gamma) / (alpha - 2 * beta + gamma);
          const adjustedIndex = peakIndex + delta;
          frequency = adjustedIndex * sampleRate / fftSize;
      }
      
      return { frequency, volume: maxVolume };
  }
  
  // Find the closest musical note to a given frequency
  function findClosestNote(frequency) {
      const A4 = 440;
      const noteNumber = 12 * (Math.log2(frequency / A4));
      const closestNoteNumber = Math.round(noteNumber);
      const exactFrequency = A4 * Math.pow(2, closestNoteNumber / 12);
      const cents = Math.floor(1200 * Math.log2(frequency / exactFrequency));
      
      const notes = ['A', 'A#', 'B', 'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#'];
      const octave = Math.floor(closestNoteNumber / 12) + 4;
      const noteIndex = (closestNoteNumber % 12 + 12) % 12;
      const note = notes[noteIndex];
      
      return { note, octave, cents, exactFrequency };
  }
  
  // Update the accuracy text and trigger sounds
  function updateAccuracyText(cents) {
      const sensitivity = parseInt(sensitivitySlider.value);
      const threshold = targetOctave <= 2 
          ? 8 * (11 - sensitivity) 
          : 5 * (11 - sensitivity);
      
      // Clear any existing timer
      if (perfectTimer) {
          clearTimeout(perfectTimer);
          perfectTimer = null;
      }
      
      if (Math.abs(cents) < threshold * 0.2) {
          accuracyTextEl.textContent = 'Perfect!';
          accuracyTextEl.style.color = '#2ecc71';
          
          // Only play sound after being perfect for 300ms
          perfectTimer = setTimeout(() => {
              if (!wasPerfect) {
                  perfectSound.currentTime = 0;
                  perfectSound.play().catch(e => console.log("Audio play failed:", e));
                  wasPerfect = true;
              }
          }, 300);
          
      } else {
          wasPerfect = false;
          
          if (Math.abs(cents) < threshold * 0.5) {
              accuracyTextEl.textContent = 'Very close';
              accuracyTextEl.style.color = '#27ae60';
              
              // Play close sound only when first entering "very close" range
              if (!wasClose) {
                  closeSound.currentTime = 0;
                  closeSound.play().catch(e => console.log("Audio play failed:", e));
                  wasClose = true;
              }
          } else {
              wasClose = false;
              if (Math.abs(cents) < threshold) {
                  accuracyTextEl.textContent = 'Close';
                  accuracyTextEl.style.color = '#f39c12';
              } else if (Math.abs(cents) < threshold * 1.5) {
                  accuracyTextEl.textContent = 'Near';
                  accuracyTextEl.style.color = '#e67e22';
              } else {
                  accuracyTextEl.textContent = 'Far';
                  accuracyTextEl.style.color = '#e74c3c';
              }
          }
      }
  }
});