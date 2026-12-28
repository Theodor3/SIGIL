# Arithmetic review

Bionic checked four small synthetic examples on CPU for Dev Board card 9bb4b981c8a9. Its answers agreed on the forecast-error comparison, the six-percentage-point gap and the absence of fill evidence. It returned a positive 15 cents for the ask-to-bid example. Independent calculation gives a loss of 25 cents.

The regression fixture uses an entry midpoint of 180 cents and a combined ask of 120 + 80 = 200 cents. The exit midpoint is 195 cents and the combined bid is 105 + 70 = 175 cents. The midpoint rises 15 cents while the bid less the entry ask is −25 cents. The test checks both signs and counts zero positive ask-to-bid outcomes.

See `test_ask_to_bid_sign_regression` in `research/relationships_next/test_options.py`. Study 56 uses exact arithmetic on the original quote inputs. No model-generated numbers feed its results.
