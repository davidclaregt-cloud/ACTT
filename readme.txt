@@ -0,0 +1,46 @@
ACTT -- Availability the Contract and Tour Tracker. A self-contained floor plan viewer I built while working at Spaces, tracking office availability, agreements, and tours from a single Excel workbook.
What it is
ACTT reads an availability workbook and shades every office on the floor plan by how soon it's open. The viewer is one HTML file — no server, no install. Open it in Chrome or Edge and it runs.
The header gives you three actions: create a new template workbook, download a mock workbook with sample data, or upload your own. From there:
•	Toggle between Floor A and Floor B, zoom, and read the map key (diagonal stripes mean an active tour, plum means a sales hold)
•	Search the office directory in the sidebar and jump straight to an office
•	Open the Daily tours dialog to see that day's schedule
•	Filter the availability timeline cards by date
•	Use the Test square dialog to sanity-check shading
The color legend:
•	Green — available now
•	Yellow — 1–30 days out
•	Red — 31–60 days out
•	Blue — 61+ days or unavailable
•	Purple — sales hold
•	White diagonal stripes — active tour
•	Unshaded — no office record
ACTT works on any floor plan image, not just the samples here. You trace each office's outline as polygon points into office_boundaries.txt, list your rooms in office_regions.json, and drop in your own floor plan PNG — the build script shades your space the same way. The sample floors are just one example.
The workbook has five tabs. Availability is the working sheet, with 13 columns, several of them calculated — it pulls from Agreements (7 columns of lease and customer data, including Available Date Without Agreement) and Tours (5 columns: Office ID, Tour Date in YYYY-MM-DD, Tour Time in 15-minute intervals, an Override flag for sales holds, and visitor notes) to compute each office's availability window and its color code, a number from 0 to 4 that maps to green, yellow, red, blue, and purple. Choicesis a hidden tab that feeds the dropdown validation across the workbook (its reference lists and dates span 2024–2031). And Start Here has the linking instructions.
The mock workbook ships with 113 offices — 31 on Floor A (A-01 through A-33) and 82 on Floor B (B-01 through B-82) — plus a TEST square, and sample tours on 11/28/26: A-07 at 9:30 AM, B-04 at 11:00AM, and A-09 at 2:15 PM.
How this came to be
I wrote this at Spaces as my first Python project, back in early 2025. The building I was working with had around 185 offices, because every coworking desk needed its own entry.
I drew the floor plans in Affinity Designer 2 first. It exported every SVG under the same filename, so I couldn't tell them apart. I switched to Illustrator — which then added dollar signs in front of every numeric ID, and I renamed each one by hand.
The bug that nearly beat me: the office ID lived in a separate text box from the polygon. Python could read the number, but it couldn't fill the shape. Everything looked right and nothing shaded. I quit on it for a while. I came back because I wanted to see it finished, and I worked it out by trial and error with ChatGPT (this was before Codex existed): embed the ID into the polygon itself, so the data and the shape are one object.
The version here traces outlines over plain floor plan images instead, so nobody else has to fight that fight.
How it works
A Python build script, build.py, assembles the viewer:
1.	Reads office_boundaries.txt (traced polygon points per office, # lines are comments), office_regions.json (the room list for each floor), and shapes1.json / shapes2.json(each room's center point)
2.	Loads the floor plan art, art1.png and art2.png, converts each to grayscale and remaps the pixel values so the plan lines sit cleanly under the color shading, then saves the result as a lossless WEBP embedded as base64
3.	Builds each floor's room list — office IDs come from the region order (A-01, A-02, …), skipping A-08 and A-10 — and hardcodes the common-area labels per floor: Floor A gets Lobby, Training, Meeting, and Lounge; Floor B gets Lobby, two Meeting areas, and Lounge
4.	Injects everything into the interface.htmltemplate: the assembled floor data (room boundaries, centers, images, and labels), the palette CSS and JSON from colors.json, jszip.min.js, workbook.js, tours.css, tours.js, test-square.js, app.js, and live-workbook.js
The build doesn't bake any colors into the image — the viewer draws each office's shaded polygon over the art live, from your workbook data — and the output folder sits one level up from the build script's folder. The output lands in outputs/SSA-Floorplan-Shading.html. The build's only dependencies are Python 3 and Pillow.
A second script, export_reference.py, exports the finished data for reference. Point it at the compiled HTML, a PDF saved with the viewer's Print both floors, and an empty output folder, and it writes the compiled plan data as ACTT-Floor-Plans.jsonplus a 300 DPI PNG of each floor, checking first that every office ID actually appears on its printed page. It needs PyMuPDF (requirements-export.txt). The repo includes the ACT-Floor-Plans.json it produced, so you can see the compiled data without running anything — and it's how the screenshots at the top of this README were made.
Getting started
1.	Clone this repo
2.	Install Python 3 and Pillow
3.	Run build.py to generate outputs/SSA-Floorplan-Shading.html
4.	Open that file in Chrome or Edge
5.	Click Download mock workbook in the header, then Upload workbook and pick the file you just downloaded
To start from scratch, click Create new templateinstead and fill in the tabs following the instructions on Start Here.
Customizing for your floor plan
Two things in build.py are hardcoded to the sample floors, and both are one-line edits:
•	The skipped offices: the line if office_id in ('A-08', 'A-10'): inside the room loop. Change or delete that tuple to match your own plan's non-office rooms.
•	The common-area labels: the common list in the floor_data[letter] block, where each entry is an x/y position and a label like [510, 369, 'Lobby']. The first list is Floor A's, the second is Floor B's — point them at your own plan's Lobby, Meeting, and Lounge spots.
Everything else — boundaries, regions, centers, and art — already comes from the data files.
The sample data here is mock data. The repo has been scrubbed of any real customer information.
