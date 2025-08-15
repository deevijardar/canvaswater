# Water Bottle 3D Animation

A Flask web application that showcases 3D water bottle models with smooth, professional-looking scroll-based animations using Three.js.

## Features

- Interactive 3D bottle models with smooth transitions
- Scroll-based camera animations
- Swipe gestures for mobile users
- Button controls for model selection
- Dynamic lighting and environment mapping

## Project Structure

```
CVNS/
  - app.py                 # Flask application
  - requirements.txt       # Python dependencies
  - static/                # Static assets
    - css/
      - styles.css         # Main stylesheet
    - js/
      - bottle_animation.js # 3D animation logic
    - models/              # 3D models (GLB format)
      - sagebottle.glb
      - rsolbottle.glb
      - mimesisbottle.glb
    - textures/            # Texture maps
      - env/               # Environment maps for reflections
  - templates/             # HTML templates
    - index.html           # Main page template
```

## Setup

1. Install the required dependencies:

```
pip install -r requirements.txt
```

2. Run the Flask application:

```
python app.py
```

3. Open your web browser and navigate to:

```
http://127.0.0.1:5000/
```

## Code Organization

The application follows proper code organization principles:

- **HTML (index.html)**: Provides the basic structure
- **CSS (styles.css)**: Contains all styling rules
- **JavaScript (bottle_animation.js)**: Handles 3D rendering and animations

## Browser Compatibility

- Chrome 60+
- Firefox 60+
- Safari 12+
- Edge 79+
- Mobile browsers with WebGL support 