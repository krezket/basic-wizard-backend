const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const axios = require('axios');
const tzlookup = require('tz-lookup');

// Load environment variables from .env file
dotenv.config();

const MIN_YEAR = 1800;

function toInteger(value) {
        if (typeof value === 'number') {
                return Number.isInteger(value) ? value : null;
        }

        if (typeof value !== 'string' || value.trim() === '') {
                return null;
        }

        const number = Number(value.trim());
        return Number.isInteger(number) ? number : null;
}

function toNumber(value) {
        if (typeof value === 'number') {
                return Number.isFinite(value) ? value : null;
        }

        if (typeof value !== 'string' || value.trim() === '') {
                return null;
        }

        const number = Number(value.trim());
        return Number.isFinite(number) ? number : null;
}

function isValidTimeZone(value) {
        if (typeof value !== 'string' || value.trim() === '') {
                return false;
        }

        try {
                // Throws RangeError for anything the ICU database doesn't know.
                new Intl.DateTimeFormat('en-US', { timeZone: value.trim() });
                return true;
        } catch {
                return false;
        }
}

// Turns the raw request body into a chart subject, or into a list of
// complaints. Everything the ephemeris depends on is checked here so bad
// input comes back as a 400 we can explain instead of a 500 from RapidAPI.
function buildSubject(data) {
        const errors = [];

        const integerField = (field, min, max) => {
                const value = toInteger(data[field]);

                if (value === null || value < min || value > max) {
                        errors.push(`${field} must be a whole number between ${min} and ${max}`);
                        return null;
                }

                return value;
        };

        const coordinateField = (field, limit) => {
                const value = toNumber(data[field]);

                if (value === null || Math.abs(value) > limit) {
                        errors.push(`${field} must be a number between ${-limit} and ${limit}`);
                        return null;
                }

                return value;
        };

        const year = integerField('year', MIN_YEAR, new Date().getFullYear());
        const month = integerField('month', 1, 12);
        const day = integerField('day', 1, 31);
        const hour = integerField('hour', 0, 23);
        const minute = integerField('minute', 0, 59);

        // Rejects 31 April and 29 February in a common year.
        if (year !== null && month !== null && day !== null) {
                const probe = new Date(Date.UTC(year, month - 1, day));

                if (probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
                        errors.push(`${year}-${month}-${day} is not a real date`);
                }
        }

        const latitude = coordinateField('latitude', 90);
        const longitude = coordinateField('longitude', 180);

        const city = typeof data.city === 'string' ? data.city.trim() : '';

        if (city === '') {
                errors.push('city is required');
        }

        const nation = typeof data.nation === 'string' ? data.nation.trim().toUpperCase() : '';

        if (!/^[A-Z]{2}$/.test(nation)) {
                errors.push('nation must be a two-letter country code');
        }

        // The birth place's own zone. A fixed UTC offset would be wrong here:
        // the ephemeris needs the named zone to apply the historical DST rules
        // that were in force on the birth date.
        let timezone = isValidTimeZone(data.timezone) ? data.timezone.trim() : null;

        if (!timezone && latitude !== null && longitude !== null) {
                try {
                        timezone = tzlookup(latitude, longitude);
                } catch (error) {
                        errors.push('could not determine a timezone for those coordinates');
                }
        }

        if (errors.length > 0) {
                return { errors };
        }

        return {
                subject: {
                        name: (typeof data.wizardName === 'string' && data.wizardName.trim()) || 'Wizard',
                        year,
                        month,
                        day,
                        hour,
                        minute,
                        city,
                        nation,
                        longitude,
                        latitude,
                        timezone,
                        zodiac_type: 'Tropical',
                        houses_system_identifier: 'P'
                }
        };
}

const app = express();
const PORT = process.env.PORT || 3000;

// Enable CORS so your frontend can communicate with this backend
app.use(cors());
app.use(express.json());

// Create the proxy route
app.get('/api/countries', async (req, res) => {
        // Grab the search query from the frontend request (e.g., ?q=Canada)
        const searchQuery = req.query.q;

        if (!searchQuery) {
                return res.status(400).json({ error: 'Search query is required' });
        }

        const options = {
                method: 'GET',
                url: 'https://city-and-state-search-api.p.rapidapi.com/countries/search',
                params: {
                        q: searchQuery,
                },
                headers: {
                        'x-rapidapi-key': process.env.RAPIDAPI_KEY, // Safely hidden on the server!
                        'x-rapidapi-host': 'city-and-state-search-api.p.rapidapi.com',
                        'Content-Type': 'application/json'
                }
        };

        try {
                const response = await axios.request(options);
                // Send the data back to your frontend
                res.json(response.data);
        } catch (error) {
                console.error("Backend API Error:", error.message);
                res.status(500).json({ error: 'Failed to fetch data' });
        }
});

app.get('/api/cities', async (req, res) => {
        const searchQuery = req.query.q;
        const countryID = req.query.country_id;

        if (!searchQuery) {
                return res.status(400).json({ error: 'Search query is required' });
        }

        const options = {
                method: 'GET',
                url: 'https://city-and-state-search-api.p.rapidapi.com/cities/search',
                params: {
                        q: searchQuery,
                        country_id: countryID
                },
                headers: {
                        'x-rapidapi-key': process.env.RAPIDAPI_KEY, // Safely hidden on the server!
                        'x-rapidapi-host': 'city-and-state-search-api.p.rapidapi.com',
                        'Content-Type': 'application/json'
                }
        };

        try {
                const response = await axios.request(options);
                // Send the data back to your frontend
                res.json(response.data);
        } catch (error) {
                console.error("Backend API Error:", error.message);
                res.status(500).json({ error: 'Failed to fetch data' });
        }
});

app.get('/api/citydetails/:id', async (req, res) => {
        const cityid = req.params.id;

        if (!cityid) {
                return res.status(400).json({ error: 'Search query is required' });
        }

        const options = {
                method: 'GET',
                url: `https://city-and-state-search-api.p.rapidapi.com/cities/${encodeURIComponent(cityid)}`,
                headers: {
                        'x-rapidapi-key': process.env.RAPIDAPI_KEY, // Safely hidden on the server!
                        'x-rapidapi-host': 'city-and-state-search-api.p.rapidapi.com',
                        'Content-Type': 'application/json'
                }
        };

        try {
                const response = await axios.request(options);
                // Send the data back to your frontend
                res.json(response.data);
        } catch (error) {
                console.error("Backend API Error:", error.message);
                res.status(500).json({ error: 'Failed to fetch data' });
        }
});

app.post('/api/astrologer', async (req, res) => {
        const userData = req.body;

        if (!userData || typeof userData !== 'object') {
                return res.status(400).json({ error: 'userData is required' });
        }

        const { subject, errors } = buildSubject(userData);

        if (errors) {
                return res.status(400).json({ error: 'Invalid birth details', details: errors });
        }

        const options = {
                method: 'POST',
                url: 'https://astrologer.p.rapidapi.com/api/v5/chart/birth-chart',
                headers: {
                        'x-rapidapi-key': process.env.RAPIDAPI_KEY, // Safely hidden on the server!
                        'x-rapidapi-host': 'astrologer.p.rapidapi.com',
                        'Content-Type': 'application/json'
                },
                data: {
                        subject,
                        theme: 'dark',
                        language: 'EN',
                        transparent_background: true,
                        custom_title: `Birth Chart: ${subject.name}`,
                }
        };

        try {
                const response = await axios.request(options);
                // // Send the data back to your frontend
                // console.log(response.data.chart_data.subject.sun);
                // console.log(response.data.chart_data.subject.moon);
                // console.log(response.data.chart_data.subject.mercury);
                // console.log(response.data.chart_data.subject.venus);
                // console.log(response.data.chart_data.subject.mars);
                // console.log(response.data.chart_data.subject.jupiter);
                // console.log(response.data.chart_data.subject.saturn);
                // console.log(response.data.chart_data.subject.uranus);
                // console.log(response.data.chart_data.subject.neptune);
                // console.log(response.data.chart_data.subject.pluto);
                // console.log(response.data.chart_data.subject.ascendant);
                // console.log(response.data.chart_data.subject.descendant);
                // console.log(response.data.chart_data.subject.medium_coeli);
                // console.log(response.data.chart_data.subject.imum_coeli);
                // console.log(response.data.chart_data.subject.chiron);
                // console.log(response.data.chart_data.subject.mean_lilith);
                //
                // res.json(response.data.chart_data.subject);
                res.json(response.data);
        } catch (error) {
                console.error("Backend API Error:", error.response?.data || error.message);
                res.status(500).json({ error: 'Failed to fetch data', details: error.response?.data });
        }
});

// Start the server, unless this file was required for testing
if (require.main === module) {
        app.listen(PORT, () => {
                console.log(`Server is running on http://localhost:${PORT}`);
        });
}

module.exports = { app, buildSubject };
